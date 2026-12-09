import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { GET } from '../../app/api/users/me/route'
import { signUp } from './users'
import { auth } from '@/auth'

// Only the Auth.js session is faked; the real getSessionUser and hasAccess run (ADR-0032).
vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('server-only', () => ({}))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

async function signedInUser(name: string) {
  const user = await signUp({ username: name, email: `${name}@test.com`, password: 'password123', cuisinePreferences: [], dietaryRestrictions: [] })
  vi.mocked(auth).mockResolvedValue({ user: { id: String(user.id), name }, expires: '2999-01-01' } as never)
  return user
}

describe('GET /api/users/me (integration)', () => {
  beforeEach(() => {
    vi.stubEnv('INVITE_ONLY_ACCESS', 'true')
    vi.mocked(auth).mockReset()
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await pool.query(`DELETE FROM invites WHERE lower(email) LIKE 'itestme%'`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestme%'`)
  })
  afterAll(async () => { await pool.end() })

  it('answers 401 for a Waitlisted User (no Invite)', async () => {
    await signedInUser('itestmewait')
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('answers 200 with the profile for an Invited User', async () => {
    const user = await signedInUser('itestmeinvited')
    await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, ['itestmeinvited@test.com', 'itestmeinvited-hash'])
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.id).toBe(String(user.id))
    expect(body.username).toBe('itestmeinvited')
    expect(body).not.toHaveProperty('password')
  })
})
