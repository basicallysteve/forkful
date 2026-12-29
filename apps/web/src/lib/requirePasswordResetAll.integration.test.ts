import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { signUp, requirePasswordResetAll, previewPasswordResetAll } from './users'
import { issueAccessToken } from './accessTokens'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/email', () => ({ sendGoodbyeEmail: vi.fn().mockResolvedValue(undefined), sendDeactivationExpiryWarningEmail: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

async function makeUser(name: string) {
  const user = await signUp({ username: name, email: `${name}@test.com`, password: 'Curr3nt!Passw0rd', cuisinePreferences: [], dietaryRestrictions: [] })
  return Number(user.id)
}
const flagOf = async (id: number) =>
  (await pool.query(`SELECT password_reset_required AS f FROM users WHERE id = $1`, [id])).rows[0].f as boolean
const liveTokens = async (id: number) =>
  (await pool.query(`SELECT count(*)::int AS n FROM access_tokens WHERE user_id = $1 AND revoked_at IS NULL`, [id])).rows[0].n as number

// requirePasswordResetAll flags EVERY live user, so it must never run against the shared dev DB
// (agent_tester, maya_cooks...). CI sets CI=true and uses a clean database.
describe.skipIf(!process.env.CI)('requirePasswordResetAll (integration, #882)', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestreqall%'`)
  })
  afterAll(async () => { await pool.end() })

  async function seed() {
    const admin = await makeUser('itestreqalladmin')
    const a = await makeUser('itestreqalla')
    const b = await makeUser('itestreqallb')
    const oauth = await makeUser('itestreqalloauth')
    await pool.query(`UPDATE users SET password = NULL WHERE id = $1`, [oauth])
    const deleted = await makeUser('itestreqalldeleted')
    await pool.query(`UPDATE users SET date_deleted = now() WHERE id = $1`, [deleted])
    return { admin, a, b, oauth, deleted }
  }

  it('flags and signs out everyone with a password except the admin, skipping OAuth-only and deleted users', async () => {
    const { admin, a, b, oauth, deleted } = await seed()
    await issueAccessToken(a)
    await issueAccessToken(admin)
    const result = await requirePasswordResetAll(admin)
    // Other dev users may exist, so the counts are at least ours.
    expect(result.affected).toBeGreaterThanOrEqual(2)
    expect(result.skippedOAuth).toBeGreaterThanOrEqual(1)
    expect(await flagOf(a)).toBe(true)
    expect(await flagOf(b)).toBe(true)
    expect(await liveTokens(a)).toBe(0)
    expect(await flagOf(admin)).toBe(false)
    expect(await liveTokens(admin)).toBe(1)
    expect(await flagOf(oauth)).toBe(false)
    expect(await flagOf(deleted)).toBe(false)
  })

  it('the preview counts without changing anything and matches what the run then reports', async () => {
    const { admin, a } = await seed()
    const preview = await previewPasswordResetAll(admin)
    expect(preview.affected).toBeGreaterThanOrEqual(2)
    expect(await flagOf(a)).toBe(false)
    expect(await requirePasswordResetAll(admin)).toEqual(preview)
  })
})
