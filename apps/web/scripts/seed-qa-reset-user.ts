#!/usr/bin/env bun
/**
 * Dev only: create or reuse the QA user `testpw3qa` in the forkful-dev database, give it a fresh
 * random password and set or clear `password_reset_required` (ADR-0043), so the forced reset
 * screen can be tested by hand before the admin setter exists.
 *
 *   bun seed:qa-reset-user -- --flag          # flagged: every page lands on /reset-password
 *   bun seed:qa-reset-user -- --clear-flag    # unflagged (also the default with no flag)
 *   bun seed:qa-reset-user -- --pwned         # unflagged, password on the fake Pwned Passwords list: signing in flags it (#816)
 *   add --credentials-file <path>             # where to write the password (default: the OS temp dir)
 *
 * Refuses unless every database URL is forkful-dev (assertDevDatabase, as the dev Invite seed).
 * Sends no email, never prints the password (it goes to a mode 600 JSON file whose path is
 * printed), and creates the user's Invite directly so the invite-only lock lets it in.
 */
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertDevDatabase } from './devInviteSeed'
import { parseQaResetArgs, generateQaPassword, QA_RESET_EMAIL, QA_RESET_USERNAME } from './seedQaResetUser'

assertDevDatabase(process.env)

const args = parseQaResetArgs(process.argv.slice(2))

// Imported after the guard: '@/db' connects on import.
const [{ eq }, { db }, { users }, { hashPassword }, { createInvite }] = await Promise.all([
  import('drizzle-orm'), import('@/db'), import('@/db/schema'), import('@/lib/users'), import('@/lib/invites'),
])

const password = generateQaPassword({ pwned: args.pwned })
const hashed = await hashPassword(password)
const now = new Date()
const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.username, QA_RESET_USERNAME))
if (existing) {
  await db.update(users)
    .set({ password: hashed, passwordChangedAt: now, passwordResetRequired: args.flag, dateDeleted: null })
    .where(eq(users.id, existing.id))
} else {
  await db.insert(users).values({
    username: QA_RESET_USERNAME, email: QA_RESET_EMAIL, password: hashed, passwordChangedAt: now,
    passwordResetRequired: args.flag, dateAdded: now,
  })
}
await createInvite({ email: QA_RESET_EMAIL }) // 'already-invited' is fine

const file = args.credentialsFile ?? join(tmpdir(), 'forkful-qa-reset-user.json')
writeFileSync(file, JSON.stringify({ username: QA_RESET_USERNAME, password }), { mode: 0o600 })

console.log(`QA user ${QA_RESET_USERNAME}: ${existing ? 'reused' : 'created'}, password_reset_required=${args.flag}`)
console.log(`Credentials written to ${file} (mode 600)`)
process.exit(0)
