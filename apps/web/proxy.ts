import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { isbot } from 'isbot'
import { getAccountGate, type AccountGate } from '@/lib/access'
import { readAccessTokenClaims } from '@/lib/accessTokenClaims'
import { parseBearer } from '@/lib/bearer'
import { isSessionCutOff } from '@/lib/sessionCutoff'
import { hasUnlimitedRecipeAccess } from '@/lib/entitlements'
import { decideMeter } from '@/lib/recipeMeter'
import { readMeter, signMeter, RECIPE_METER_COOKIE } from '@/lib/recipeMeterCookie'

/** Matches a Recipe detail page: /recipes/<shortId>/<slug> (not /recipes/new). */
const RECIPE_DETAIL_RE = /^\/recipes\/([^/]+)\/([^/]+)\/?$/

// Routes that require a logged-in session.
// Public browsing (/recipes, /foods, /foods/[slug]) stays accessible to all.
const PROTECTED_ROUTES = ['/pantry', '/profile', '/recipes/new', '/foods', '/foods/[slug]', '/foods/new', '/foods/[slug]/edit']

// Routes a user with password_reset_required set (ADR-0043) can still reach: the reset screen and
// what it needs to sign in, reset and sign out. /api/auth covers Auth.js, POST /api/auth/reset-password
// and DELETE /api/auth/token.
const RESET_EXEMPT_PREFIXES = ['/reset-password', '/forgot-password', '/login', '/api/auth', '/logout']

/** True when the incoming request carries any recognised session cookie. */
function detectSessionCookie(request: NextRequest): boolean {
  return (
    request.cookies.has('authjs.session-token') ||
    request.cookies.has('__Secure-authjs.session-token')
  )
}

/**
 * Decodes the session JWT. Auth.js names the cookie `__Secure-authjs.session-token` over https
 * and uses that name as the decryption salt; getToken only looks for the plain name unless told
 * `secureCookie`, so on https (previews, production) it would return null for a valid session.
 */
function readSessionToken(request: NextRequest) {
  return getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    secureCookie: request.cookies.has('__Secure-authjs.session-token'),
  })
}

function isResetExempt(pathname: string): boolean {
  return RESET_EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

type WebSession = { userId: number; gate: AccountGate }

/**
 * The signed-in web session for this request, or null. One account lookup (getAccountGate), done
 * once per request and shared by every check below. "Signed in" means what getSessionUser means:
 * the cookie decodes, the account exists and is active, and the cookie was not cut off by
 * `sessions_revoked_at`. A password_reset_required user IS a session here (the flag is read from
 * the gate, never from the cookie).
 */
async function loadWebSession(request: NextRequest): Promise<WebSession | null> {
  const token = await readSessionToken(request)
  const userId = Number(token?.userId)
  if (!token || !Number.isFinite(userId)) return null
  const gate = await getAccountGate(userId, request)
  if (!gate || !gate.active) return null
  if (isSessionCutOff(token.sessionStartedAt as number | undefined, gate.sessionsRevokedAt)) return null
  return { userId, gate }
}

/** A cookie that no longer makes a session (cut off, deactivated, undecodable): sign in again, with a note. */
function signedOutRedirect(request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL('/login?signedOut=1', request.nextUrl))
}

/**
 * Gate for /reset-password:
 * - A valid ?token= query param (email-link flow) is always allowed through.
 * - Otherwise the user must be signed in with password_reset_required set (ADR-0043).
 * Returns a redirect response when access should be denied, null when it's fine.
 */
async function checkResetPasswordAccess(
  request: NextRequest,
  hasSessionCookie: boolean,
): Promise<NextResponse | null> {
  if (request.nextUrl.searchParams.has('token')) return null

  if (!hasSessionCookie) {
    return NextResponse.redirect(new URL('/login', request.nextUrl))
  }

  const session = await loadWebSession(request)
  if (!session) return signedOutRedirect(request)
  if (!session.gate.passwordResetRequired) {
    return NextResponse.redirect(new URL('/login', request.nextUrl))
  }

  return null
}

/**
 * ADR-0043: a signed-in user with password_reset_required set is sent to /reset-password from every
 * page that is not exempt. A Waitlisted User can't use the app, so a reset would be pointless: skip
 * it and let the access lock send account pages to /waitlist.
 */
function checkResetRequiredRedirect(request: NextRequest, session: WebSession): NextResponse | null {
  if (!session.gate.passwordResetRequired || !session.gate.invited) return null
  return NextResponse.redirect(new URL('/reset-password', request.nextUrl))
}

function isProtectedRoute(pathname: string): boolean {
  return PROTECTED_ROUTES.some((route) => pathname.startsWith(route))
}

/**
 * Protect routes that require an active session.
 * Returns a redirect to /login when the route is protected and no session cookie
 * is present, null otherwise.
 */
function checkProtectedRoute(
  request: NextRequest,
  pathname: string,
  hasSessionCookie: boolean,
): NextResponse | null {
  if (isProtectedRoute(pathname) && !hasSessionCookie) {
    return NextResponse.redirect(new URL('/login', request.nextUrl))
  }
  return null
}

// Account pages behind the invite-only lock (ADR-0032). Public routes (/recipes, /blog, /about,
// /waitlist, /waitlist/leave, public recipes) are deliberately absent (ADR-0020).
const LOCKED_ROUTES = ['/pantry', '/profile', '/recipes/new', '/foods', '/log', '/shopping-list', '/welcome', '/admin']

function isLockedRoute(pathname: string): boolean {
  return LOCKED_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))
}

/**
 * Invite-only lock: a signed-in user without an Invite (and who is not the admin) is sent to
 * /waitlist. Checked against the database on every request (the gate lookup) so a revoked Invite
 * takes effect on the next click. Returns a redirect, or null when allowed or not applicable.
 */
function checkAccessLock(request: NextRequest, pathname: string, session: WebSession): NextResponse | null {
  if (!isLockedRoute(pathname) || session.gate.invited) return null
  return NextResponse.redirect(new URL('/waitlist', request.nextUrl))
}

/**
 * Recipe View Limit metering (Signup Wall).
 *
 * Runs only on GET requests to a Recipe detail page. Exempt viewers — those with
 * Unlimited Recipe Access (logged-in) and known crawlers — pass through untouched.
 * For an Anonymous Visitor, evaluates the signed meter cookie, writes the updated
 * cookie, and forwards the gate decision to the Server Component via the
 * `x-recipe-gated` request header (always set authoritatively, overriding any
 * client-supplied value). Returns null when metering does not apply.
 */
async function meterRecipeView(
  request: NextRequest,
  pathname: string,
  isAuthenticated: boolean,
): Promise<NextResponse | null> {
  if (request.method !== 'GET') return null

  const match = pathname.match(RECIPE_DETAIL_RE)
  if (!match) return null
  const shortId = match[1]

  // Entitlement is decided against a *verified* session, not mere cookie
  // presence — a stale or forged session cookie must not grant Unlimited
  // Recipe Access and silently bypass the meter.
  if (hasUnlimitedRecipeAccess({ isAuthenticated })) return null
  if (isbot(request.headers.get('user-agent') ?? '')) return null

  // Without a real secret the HMAC key would be guessable and meter cookies
  // forgeable. Rather than sign with an empty key, skip metering entirely — a
  // misconfigured environment fails open (no wall) instead of insecurely.
  const secret = process.env.AUTH_SECRET
  if (!secret) return null

  const payload = await readMeter(request.cookies.get(RECIPE_METER_COOKIE)?.value, secret)
  const { gated, nextPayload } = decideMeter(payload, shortId, Date.now())

  const forwardedHeaders = new Headers(request.headers)
  forwardedHeaders.set('x-recipe-gated', gated ? '1' : '0')

  const response = NextResponse.next({ request: { headers: forwardedHeaders } })
  response.cookies.set(RECIPE_METER_COOKIE, await signMeter(nextPayload, secret), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 40, // 40 days — comfortably longer than the 30-day window
  })
  return response
}

/**
 * The API gate (ADR-0043). Only this runs on /api/*: it acts only when a session cookie or a Bearer
 * header is present, and answers 403 {"error":"password_reset_required"} for a flagged user. It
 * mirrors getSessionUser: a Bearer header never falls back to the cookie. For a bearer the user id
 * comes from the verified JWT (no database); revocation is still checked in getSessionUser, which
 * is also the second line of defence if this lookup fails. Never throws.
 */
async function checkApiGate(request: NextRequest, pathname: string): Promise<NextResponse> {
  if (isResetExempt(pathname)) return NextResponse.next()
  try {
    const bearer = parseBearer(request.headers.get('authorization'))
    let userId: number | null = null
    if (bearer) {
      userId = (await readAccessTokenClaims(bearer))?.userId ?? null
    } else if (detectSessionCookie(request)) {
      const token = await readSessionToken(request)
      const id = Number(token?.userId)
      userId = token && Number.isFinite(id) ? id : null
    }
    if (userId === null) return NextResponse.next()
    const gate = await getAccountGate(userId, request)
    if (gate?.passwordResetRequired) {
      return NextResponse.json({ error: 'password_reset_required' }, { status: 403 })
    }
  } catch {
    // Fail open: the route's getSessionUser applies the same flag.
  }
  return NextResponse.next()
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (pathname.startsWith('/api/')) return checkApiGate(request, pathname)

  const hasSessionCookie = detectSessionCookie(request)

  if (pathname.startsWith('/reset-password')) {
    const redirect = await checkResetPasswordAccess(request, hasSessionCookie)
    return redirect ?? NextResponse.next()
  }

  // One account lookup for a signed-in request (not for the exempt pages, which never depend on it).
  const session = hasSessionCookie && !isResetExempt(pathname) ? await loadWebSession(request) : null

  if (session) {
    const resetRedirect = checkResetRequiredRedirect(request, session)
    if (resetRedirect) return resetRedirect
  } else if (hasSessionCookie && !isResetExempt(pathname) && (isLockedRoute(pathname) || isProtectedRoute(pathname))) {
    // A cookie that no longer makes a session (cut off by a password change or reset): tell the user.
    return signedOutRedirect(request)
  }

  const protectedRedirect = checkProtectedRoute(request, pathname, hasSessionCookie)
  if (protectedRedirect) return protectedRedirect

  if (session) {
    const lockRedirect = checkAccessLock(request, pathname, session)
    if (lockRedirect) return lockRedirect
  }

  const meteredResponse = await meterRecipeView(request, pathname, session !== null)
  if (meteredResponse) return meteredResponse

  return NextResponse.next()
}

export const config = {
  // Pages (everything but static files and /api) and, for the API gate only, /api/*.
  matcher: ['/api/:path*', '/((?!api|_next/static|_next/image|.*\\.(?:png|svg|jpg|ico|webp|webm)$).*)'],
}
