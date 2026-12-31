# ADR 0040: App Sessions use revocable Access Tokens read by the same session seam

## Status
Accepted (2026-12-08, #344). Amends ADR-0001 (adds a token path beside the Auth.js cookie); respects ADR-0032.

## Context
Auth.js sessions are JWT cookies (ADR-0001). A native App has no browser cookie jar, and Auth.js has no native token flow. ADR-0032 requires the invite check on every request, including future token sessions.

## Decision
- `POST /api/auth/token` (username and password), and later `/api/auth/token/google` and `/api/auth/token/apple` (native provider ID tokens verified on the server), return an **Access Token**: a signed JWT valid for 30 days, carrying a token id.
- Every issued token has a server-side row (id, user, created, last used, revoked). `getSessionUser()` accepts `Authorization: Bearer <token>` or the Auth.js cookie. For a bearer token it verifies the signature, checks that the row is not revoked, and then runs the same Access Lock and deactivation checks as for cookies. No route changes.
- Sign-out revokes the token. Account Deactivation revokes all of the User's tokens. A Waitlisted User's token stops working on the next request (ADR-0032).
- The App stores the token in the device keychain (SecureStore). Expo web uses the same token.
- Uninvited native sign-ins behave as on the web: a Waitlist Entry, never a User and never a token.

## Considered Options
- **Reuse the Auth.js cookie in the App (cookie jar or WebView sign-in):** rejected. Fragile on native, hard to revoke per device, and it ties the App to browser behaviour.
- **Stateless JWT with no token row:** rejected. A stolen or signed-out token would keep working until it expires.
- **Short-lived access token plus a refresh token:** rejected for now. The per-request DB check (ADR-0032) already gives instant lock and revoke, so refresh adds complexity without gaining much.
- **Move to a hosted auth provider (Clerk, Supabase Auth):** rejected. It would mean migrating every User and OAuth link and reworking ADR-0032.

## Consequences
- One more indexed lookup per bearer request, alongside the existing invite lookup.
- A new table means updates to `docs/erd.md` and a flow in `docs/flows/`. The migration is additive (ADR-0033).
- Sign-in rate limiting (`login_attempts`) must cover the token route.
- Expo web needs CORS from `app.eatforkful.com` to the API (Phase 2).
- A password reset by email, a forced reset, the sign-in breach check and an admin "require reset" revoke all of the user's Access Tokens. An in-App password change revokes all except the token that made it (Steve, 2026-12-21). Revocation goes through one function (revokeSessions), which also cuts web cookie sessions (ADR-0043).

## Amendment (2026-12, #902): active Apps renew their token

Steve approved renewal for active Users, to ship after the beta.

- When fewer than 10 days remain, the App exchanges its Access Token for a new one. The old token is revoked only after the new one is stored.
- Still one token type and per-request revocation; there is no refresh token.
- The token response includes the User's id, so data on the device can be kept per User (ADR-0047).
