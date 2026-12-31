import { eq, and, gt, gte, isNull, isNotNull, lt, lte, ne, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { users, login_attempts, passwordResetTokens, oauthAccounts, accountFeedback, recipes } from '@/db/schema'
import type { PasswordResetAllCounts } from '@forkful/core/lib/api/adminUsers'
import { revokeSessions } from '@/lib/sessionRevoke'
import { isPasswordPwned } from '@/lib/pwnedPasswords'
import { logWarn, captureError } from '@/lib/logger'
import { taskRunner } from '@/lib/TaskRunner'
import type { User, RecipeSuggestionFrequency, PantryExpirationFrequency, NutritionGoal } from '@forkful/core/types/User'
import bcrypt from 'bcrypt'
import crypto from 'crypto'
import { DomainError } from '@/lib/http/domainError'
import { sendGoodbyeEmail, sendDeactivationExpiryWarningEmail } from '@/lib/email'
import { defaultMealSlots } from '@/constants/userPreferences'

const USERNAME_REGEX = /^[a-zA-Z0-9_-]{3,30}$/

function mapUser(row: typeof users.$inferSelect): User {
  return {
    id: String(row.id),
    username: row.username,
    email: row.email,
    hasPassword: !!row.password,
    cuisinePreferences: row.cuisinePreferences,
    dietaryRestrictions: row.dietaryRestrictions,
    // Users created before this field default to the seeded slots.
    mealSlots: row.mealSlots ?? [...defaultMealSlots],
    avatarUrl: row.avatarUrl ?? null,
    marketingEmailOptIn: row.marketingEmailOptIn,
    recipeSuggestionFrequency: row.recipeSuggestionFrequency as RecipeSuggestionFrequency,
    pantryExpirationFrequency: row.pantryExpirationFrequency as PantryExpirationFrequency,
    enableShoppingListPricingCollection: row.enableShoppingListPricingCollection,
    nutritionGoal: {
      calories: row.calorieGoal,
      protein: row.proteinGoal !== null ? Number(row.proteinGoal) : null,
      carbs: row.carbsGoal !== null ? Number(row.carbsGoal) : null,
      fat: row.fatGoal !== null ? Number(row.fatGoal) : null,
      fiber: row.fiberGoal !== null ? Number(row.fiberGoal) : null,
    },
    dateAdded: row.dateAdded!,
    dateDeleted: row.dateDeleted,
  }
}

export async function hashPassword(password: string): Promise<string> {
    const saltRounds = 10
    return bcrypt.hash(password, saltRounds)
}

/** `db` or a transaction handle, so sign-up can run inside a caller's transaction. */
export type DbExecutor = Pick<typeof db, 'select' | 'insert'>

export async function signUp(user: { username: string; email: string; password: string; cuisinePreferences: string[]; dietaryRestrictions: string[]; marketingEmailOptIn?: boolean }, executor: DbExecutor = db): Promise<User> {
    if (!USERNAME_REGEX.test(user.username)) throw new DomainError('invalid', 'Invalid username format')

    const [existingByUsername] = await executor.select().from(users).where(eq(users.username, user.username))
    if (existingByUsername) throw new DomainError('invalid', 'Username already in use')

    const [existingByEmail] = await executor.select().from(users).where(eq(users.email, user.email))
    if (existingByEmail) throw new DomainError('invalid', 'Email already in use')

    const hashedPassword = await hashPassword(user.password)
    const now = new Date()
    const [data] = await executor.insert(users).values({
        username: user.username,
        email: user.email,
        password: hashedPassword,
        cuisinePreferences: user.cuisinePreferences,
        dietaryRestrictions: user.dietaryRestrictions,
        marketingEmailOptIn: user.marketingEmailOptIn ?? false,
        passwordChangedAt: now,
        dateAdded: now,
        dateDeleted: null,
    }).returning();

    return mapUser(data)
}

export async function login({ username, password, ipAddress }: { username: string; password: string; ipAddress: string }): Promise<User> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)

    // IP-based rate limit — catches attempts against non-existent usernames too
    const recentFailedByIp = await db.select().from(login_attempts)
        .where(and(
            eq(login_attempts.ipAddress, ipAddress),
            eq(login_attempts.successful, 0),
            gte(login_attempts.dateAdded, oneHourAgo)
        ))

    if (recentFailedByIp.length >= 5) {
        throw new Error('Too many failed login attempts. Please try again later.')
    }

    const [user] = await db.select().from(users).where(eq(users.username, username))

    // Per-user rate limit — independent of IP so VPN rotation doesn't bypass it
    if (user) {
        const recentFailedByUser = await db.select().from(login_attempts)
            .where(and(
                eq(login_attempts.userId, user.id),
                eq(login_attempts.successful, 0),
                gte(login_attempts.dateAdded, oneHourAgo)
            ))

        if (recentFailedByUser.length >= 5) {
            throw new Error('Too many failed login attempts. Please try again later.')
        }
    }

    if (!user || !user.password) {
        await trackLoginAttempt({ ipAddress, successful: false })
        throw new Error('Invalid username or password')
    }

    const passwordMatch = await bcrypt.compare(password, user.password)
    if (!passwordMatch) {
        await trackLoginAttempt({ userId: user.id, ipAddress, successful: false })
        throw new Error('Invalid username or password')
    }

    if (user.dateDeleted) {
        throw new Error('ACCOUNT_DEACTIVATED')
    }

    if (!user.passwordResetRequired) await flagIfPasswordPwned(user.id, password)

    return mapUser(user)
}

/**
 * ADR-0043: after the password verified, look it up in Pwned Passwords. A hit sets
 * `password_reset_required` and cuts off every other session. Ordering: the flag and cutoff are
 * written before this sign-in returns, so the cookie (`sessionStartedAt`, stamped after authorize)
 * and the Access Token (issued after login) of THIS sign-in both start after `sessions_revoked_at`
 * and survive; the flag then sends them to the reset screen (web) or answers 403 (App). An
 * already flagged user is skipped (nothing to set, and their sessions were cut when it was set).
 * Never blocks the sign-in: 'unknown' or any failure lets it through. Not called for OAuth
 * sign-ins, which never reach login(). Logs carry neither the password nor its hash.
 */
async function flagIfPasswordPwned(userId: number, password: string): Promise<void> {
    try {
        const result = await isPasswordPwned(password)
        if (result === 'unknown') {
            logWarn('Password check unavailable at sign-in', { area: 'auth', check: 'pwned', status: result })
            return
        }
        if (result !== true) return
        await taskRunner.run(
            () => db.update(users).set({ passwordResetRequired: true }).where(eq(users.id, userId)),
            'auth.password_reset_required_set',
        )
        await revokeSessions(userId)
    } catch (error) {
        captureError(error, { area: 'auth' })
    }
}

export async function trackLoginAttempt({ userId, successful, ipAddress }: { userId?: number; successful: boolean; ipAddress: string }) {
    await db.insert(login_attempts).values({
        userId: userId ?? null,
        successful: successful ? 1 : 0,
        ipAddress,
        dateAdded: new Date(),
    })
}

// Successful logins always include a userId, so successful=1 + userId=null is
// uniquely available to tag password-reset requests without touching the schema.
export async function checkPasswordResetRateLimit(ipAddress: string): Promise<void> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)
    const rows = await db.select({ id: login_attempts.id })
        .from(login_attempts)
        .where(and(
            eq(login_attempts.ipAddress, ipAddress),
            eq(login_attempts.successful, 1),
            isNull(login_attempts.userId),
            gte(login_attempts.dateAdded, oneHourAgo),
        ))
    if (rows.length >= 3) {
        throw new DomainError('invalid', 'Too many password reset requests. Please try again later.')
    }
}

function hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex')
}

export async function createPasswordResetToken(email: string): Promise<{ token: string; userId: number } | null> {
    const [user] = await db.select({ id: users.id, password: users.password })
        .from(users)
        .where(and(eq(users.email, email), isNull(users.dateDeleted)))

    if (!user || !user.password) return null

    const now = new Date()

    // Delete previous tokens for this user — expired, used, or superseded by this request
    await db.delete(passwordResetTokens)
        .where(and(
            eq(passwordResetTokens.userId, user.id),
            or(isNotNull(passwordResetTokens.usedAt), lt(passwordResetTokens.expiresAt, now)),
        ))

    const rawToken = crypto.randomBytes(32).toString('hex')
    const tokenHash = hashToken(rawToken)
    const expiresAt = new Date(now.getTime() + 60 * 60 * 1000)

    await db.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash,
        expiresAt,
    })

    return { token: rawToken, userId: user.id }
}

export async function redeemPasswordResetToken(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = hashToken(rawToken)
    const now = new Date()
    const hashedPassword = await hashPassword(newPassword)

    await db.transaction(async (tx) => {
        // Atomically claim the token — only one concurrent request can win this update
        const [claimed] = await tx.update(passwordResetTokens)
            .set({ usedAt: now })
            .where(and(
                eq(passwordResetTokens.tokenHash, tokenHash),
                isNull(passwordResetTokens.usedAt),
                gte(passwordResetTokens.expiresAt, now),
            ))
            .returning({ userId: passwordResetTokens.userId })

        if (!claimed) throw new DomainError('invalid', 'Invalid or expired reset link')

        // Guard against resetting to the same password
        const [user] = await tx.select({ password: users.password })
            .from(users)
            .where(eq(users.id, claimed.userId))
        if (user?.password && await bcrypt.compare(newPassword, user.password)) {
            throw new DomainError('invalid', 'New password must be different from your current password')
        }

        await tx.update(users)
            .set({ password: hashedPassword, passwordChangedAt: now })
            .where(eq(users.id, claimed.userId))
        // A reset ends every App session (ADR-0040); ADR-0006 reset flow is otherwise unchanged.
        await revokeSessions(claimed.userId, { tx })
    })
}

/** True when a User row has this email (case-insensitive); same test as the admin "Has account" tag. */
export async function emailHasAccount(email: string): Promise<boolean> {
    const [row] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`).limit(1)
    return Boolean(row)
}

export async function getOAuthProvidersForEmail(email: string): Promise<string[]> {
    const [user] = await db.select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), isNull(users.dateDeleted)))

    if (!user) return []

    const accounts = await db.select({ provider: oauthAccounts.provider })
        .from(oauthAccounts)
        .where(eq(oauthAccounts.userId, user.id))

    return accounts.map(a => a.provider)
}

export async function getUser(userId: number): Promise<User | null> {
    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user) return null
    return mapUser(user)
}

export async function updateUserAvatar({ userId, avatarUrl, oldAvatarUrl }: { userId: number; avatarUrl: string; oldAvatarUrl: string | null }): Promise<void> {
    await db.update(users).set({ avatarUrl }).where(eq(users.id, userId))
    if (oldAvatarUrl) {
        const { del } = await import('@vercel/blob')
        await del(oldAvatarUrl).catch(() => null)
    }
}

export async function deleteUserAvatar(userId: number, oldAvatarUrl: string | null): Promise<void> {
    await db.update(users).set({ avatarUrl: null }).where(eq(users.id, userId))
    if (oldAvatarUrl) {
        const { del } = await import('@vercel/blob')
        await del(oldAvatarUrl).catch(() => null)
    }
}

export async function completeOnboarding(userId: number, data: { cuisinePreferences: string[]; dietaryRestrictions: string[]; marketingEmailOptIn?: boolean }): Promise<void> {
    await db.update(users).set({
        cuisinePreferences: data.cuisinePreferences,
        dietaryRestrictions: data.dietaryRestrictions,
        marketingEmailOptIn: data.marketingEmailOptIn ?? false,
        onboardingCompletedAt: new Date(),
    }).where(eq(users.id, userId))
}

export async function updateUserPreferences(userId: number, data: { cuisinePreferences: string[]; dietaryRestrictions: string[] }): Promise<void> {
    await db.update(users).set({
        cuisinePreferences: data.cuisinePreferences,
        dietaryRestrictions: data.dietaryRestrictions,
    }).where(eq(users.id, userId))
}

export async function updateMealSlots(userId: number, mealSlots: string[]): Promise<void> {
    await db.update(users).set({ mealSlots }).where(eq(users.id, userId))
}

export async function updateUserEmail(userId: number, newEmail: string): Promise<void> {
    const [existing] = await db.select().from(users).where(eq(users.email, newEmail))
    if (existing && existing.id !== userId) throw new DomainError('invalid', 'Email already in use')
    await db.update(users).set({ email: newEmail }).where(eq(users.id, userId))
}

export async function updateUserPassword({ userId, currentPassword, newPassword, exceptTokenId }: { userId: number; currentPassword: string; newPassword: string; exceptTokenId?: string }): Promise<void> {
    const [user] = await db.select().from(users).where(eq(users.id, userId))
    if (!user || !user.password) throw new DomainError('invalid', 'User not found')
    const match = await bcrypt.compare(currentPassword, user.password)
    if (!match) throw new DomainError('invalid', 'Current password is incorrect')
    const hashed = await hashPassword(newPassword)
    await db.transaction(async (tx) => {
        await tx.update(users).set({ password: hashed, passwordChangedAt: new Date() }).where(eq(users.id, userId))
        // Other devices sign out; the one that made the change keeps its token (ADR-0040) or, for a
        // cookie, refreshes its session via update() (see canRefreshSession).
        await revokeSessions(userId, { keepTokenId: exceptTokenId, tx })
    })
}

/**
 * The forced reset (ADR-0043): sets the new password, clears `password_reset_required` and cuts
 * off every other session. `keepTokenId` is the App device that made the request, which stays
 * signed in; a web browser keeps its cookie through the session `update()` proof instead.
 */
export async function forceResetPassword(userId: number, newPassword: string, { keepTokenId }: { keepTokenId?: string } = {}): Promise<void> {
    const [user] = await db.select({ password: users.password }).from(users).where(eq(users.id, userId))
    if (!user) throw new DomainError('invalid', 'User not found')

    // Guard against resetting to the same password
    if (user.password && await bcrypt.compare(newPassword, user.password)) {
        throw new DomainError('invalid', 'New password must be different from your current password')
    }

    const hashed = await hashPassword(newPassword)
    await db.transaction(async (tx) => {
        await tx.update(users)
            .set({ password: hashed, passwordChangedAt: new Date(), passwordResetRequired: false })
            .where(eq(users.id, userId))
        await revokeSessions(userId, { keepTokenId, tx })
    })
}

export async function updateUsername(userId: number, newUsername: string): Promise<void> {
    if (!USERNAME_REGEX.test(newUsername)) throw new DomainError('invalid', 'Invalid username format')
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.username, newUsername))
    if (existing && existing.id !== userId) throw new DomainError('invalid', 'Username already in use')
    await db.update(users).set({ username: newUsername }).where(eq(users.id, userId))
}

export async function updateEmailPreferences(userId: number, data: {
    marketingEmailOptIn: boolean
    recipeSuggestionFrequency: RecipeSuggestionFrequency
    pantryExpirationFrequency: PantryExpirationFrequency
}): Promise<void> {
    await db.update(users).set(data).where(eq(users.id, userId))
}

export async function updateShoppingPreferences(userId: number, data: {
    enableShoppingListPricingCollection: boolean
}): Promise<void> {
    await db.update(users).set(data).where(eq(users.id, userId))
}

// Set/clear the User's Nutrition Goal. Each field is independently nullable — a null clears that
// target while leaving the others intact. Macros are written as strings to the numeric columns
// (same convention as the food macro columns).
export async function updateNutritionGoal(userId: number, goal: NutritionGoal): Promise<void> {
    await db.update(users).set({
        calorieGoal: goal.calories,
        proteinGoal: goal.protein !== null ? String(goal.protein) : null,
        carbsGoal: goal.carbs !== null ? String(goal.carbs) : null,
        fatGoal: goal.fat !== null ? String(goal.fat) : null,
        fiberGoal: goal.fiber !== null ? String(goal.fiber) : null,
    }).where(eq(users.id, userId))
}

export async function deactivateAccount(userId: number): Promise<void> {
    const [user] = await db.select({ email: users.email, username: users.username })
        .from(users).where(eq(users.id, userId))
    await db.update(users).set({ dateDeleted: new Date() }).where(eq(users.id, userId))
    // App sessions end with the account (ADR-0040); reactivation needs a fresh sign-in.
    await revokeSessions(userId)
    if (user) {
        sendGoodbyeEmail({ to: user.email, username: user.username, action: 'deactivated' }).catch(() => null)
    }
}

export async function reactivateAccount(userId: number): Promise<void> {
    await db.update(users)
        .set({ dateDeleted: null, deactivationWarningEmailSentAt: null })
        .where(eq(users.id, userId))
}

export async function deleteAccount(userId: number): Promise<void> {
    const [user] = await db.select({ email: users.email, username: users.username })
        .from(users).where(eq(users.id, userId))

    await db.transaction(async (tx) => {
        // Hard-delete private recipes and unpublished public recipes.
        // Published public recipes are anonymised via the FK onDelete:'set null' cascade when the user row is deleted.
        await tx.delete(recipes)
            .where(and(
                eq(recipes.userId, userId),
                or(
                    eq(recipes.isPublic, 0),
                    isNull(recipes.datePublished),
                ),
            ))

        // Hard-delete the user row — cascades to pantry_items, oauth_accounts,
        // password_reset_tokens, login_attempts. Published public recipes get userId set null via FK.
        await tx.delete(users).where(eq(users.id, userId))
    })

    if (user) {
        sendGoodbyeEmail({ to: user.email, username: user.username, action: 'deleted' }).catch(() => null)
    }
}

export async function createAccountFeedback(data: {
    userId: number
    action: 'deactivated' | 'deleted'
    reasons: string[]
    comment?: string
}): Promise<void> {
    await db.insert(accountFeedback).values({
        userId: data.userId,
        action: data.action,
        reasons: data.reasons,
        comment: data.comment ?? null,
    })
}

export async function processDeactivatedAccounts(): Promise<{ warned: number; deleted: number }> {
    const now = new Date()
    const elevenMonthsAgo = new Date(now.getTime() - 335 * 24 * 60 * 60 * 1000)
    const twelveMonthsAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000)

    // Auto-delete accounts deactivated for 12+ months
    const toDelete = await db.select({ id: users.id, email: users.email, username: users.username })
        .from(users)
        .where(and(isNotNull(users.dateDeleted), lte(users.dateDeleted, twelveMonthsAgo)))

    let deleted = 0
    for (const user of toDelete) {
        try {
            await deleteAccount(user.id)
            deleted++
        } catch (err) {
            console.error('[processDeactivatedAccounts] failed to delete user', user.id, err)
        }
    }

    // Send 11-month warning to accounts deactivated 335–364 days ago that haven't been warned yet.
    // Uses gt (not lt) so the window is between elevenMonthsAgo and twelveMonthsAgo, not beyond it.
    const toWarn = await db.select({ id: users.id, email: users.email, username: users.username, dateDeleted: users.dateDeleted })
        .from(users)
        .where(and(
            isNotNull(users.dateDeleted),
            lte(users.dateDeleted, elevenMonthsAgo),
            gt(users.dateDeleted, twelveMonthsAgo),
            isNull(users.deactivationWarningEmailSentAt),
        ))

    let warned = 0
    for (const user of toWarn) {
        try {
            // Claim the warning slot atomically before sending — prevents double-send if
            // two cron instances overlap and both selected this user before either updated.
            const [claimed] = await db.update(users)
                .set({ deactivationWarningEmailSentAt: now })
                .where(and(eq(users.id, user.id), isNull(users.deactivationWarningEmailSentAt)))
                .returning({ id: users.id })

            if (!claimed) continue

            const deletionDate = new Date(user.dateDeleted!.getTime() + 365 * 24 * 60 * 60 * 1000)
            await sendDeactivationExpiryWarningEmail({ to: user.email, username: user.username, deletionDate })
            warned++
        } catch (err) {
            console.error('[processDeactivatedAccounts] failed to warn user', user.id, err)
        }
    }

    return { warned, deleted }
}

/**
 * Admin action (ADR-0043): flags the account so its next sign-in lands on the reset screen and signs
 * out every device now (no token or cookie is kept). An account with no password (Google only) has
 * nothing to reset, so it is refused and left untouched.
 */
export async function requirePasswordReset(username: string): Promise<'ok' | 'not_found' | 'no_password'> {
    return db.transaction(async (tx) => {
        const [user] = await tx.select({ id: users.id, password: users.password })
            .from(users).where(and(eq(users.username, username), isNull(users.dateDeleted)))
        if (!user) return 'not_found'
        if (!user.password) return 'no_password'
        await tx.update(users).set({ passwordResetRequired: true }).where(eq(users.id, user.id))
        await revokeSessions(user.id, { tx })
        return 'ok'
    })
}

/** The live users other than the admin, split into those with a password (affected) and Google-only (skipped). */
async function selectResetAllTargets(adminId: number, executor: Pick<typeof db, 'select'>) {
    const rows = await executor.select({ id: users.id, hasPassword: sql<boolean>`${users.password} IS NOT NULL` })
        .from(users).where(and(isNull(users.dateDeleted), ne(users.id, adminId)))
    const ids = rows.filter((r) => r.hasPassword).map((r) => r.id)
    return { ids, counts: { affected: ids.length, skippedOAuth: rows.length - ids.length } }
}

/** Count only (#882): who "require a reset for all users" would sign out, with nothing changed. */
export async function previewPasswordResetAll(adminId: number): Promise<PasswordResetAllCounts> {
    return (await selectResetAllTargets(adminId, db)).counts
}

/**
 * Admin action (#882, ADR-0043): requirePasswordReset for every live user with a password except the
 * admin running it, in one transaction so it is all or nothing. Google-only accounts are skipped and counted.
 */
export async function requirePasswordResetAll(adminId: number): Promise<PasswordResetAllCounts> {
    return db.transaction(async (tx) => {
        const { ids, counts } = await selectResetAllTargets(adminId, tx)
        for (const id of ids) {
            await tx.update(users).set({ passwordResetRequired: true }).where(eq(users.id, id))
            await revokeSessions(id, { tx })
        }
        return counts
    })
}
