import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { joinWaitlist, leaveWaitlist, leaveDeactivatesAccount, leaveOffersMarketingOptOut, signWaitlistLeaveToken } from './waitlist'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

async function rows(email: string) {
  const { rows } = await pool.query('SELECT email, name, marketing_email_opt_in FROM waitlist_entries WHERE lower(email) = lower($1)', [email])
  return rows
}

describe('waitlist integration tests', () => {
  // The leave token is signed with AUTH_SECRET, which CI does not have: use a test secret.
  beforeAll(() => {
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
  })
  afterEach(async () => {
    await pool.query("DELETE FROM waitlist_entries WHERE email LIKE 'itest%'")
    await pool.query("DELETE FROM invites WHERE email LIKE 'itest-lv-%'")
    await pool.query("DELETE FROM users WHERE username LIKE 'itest-lv-%'")
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await pool.end()
  })

  it('creates one entry with opt-in false and no User', async () => {
    const before = await pool.query("SELECT count(*)::int AS n FROM users WHERE lower(email) = 'itest-sam@example.com'")
    const result = await joinWaitlist({ email: 'itest-sam@example.com', name: 'Sam', marketingEmailOptIn: false })
    expect(result.created).toBe(true)
    const found = await rows('itest-sam@example.com')
    expect(found).toHaveLength(1)
    expect(found[0].name).toBe('Sam')
    expect(found[0].marketing_email_opt_in).toBe(false)
    const after = await pool.query("SELECT count(*)::int AS n FROM users WHERE lower(email) = 'itest-sam@example.com'")
    expect(after.rows[0].n).toBe(before.rows[0].n)
  })

  it('treats a differently-cased duplicate as the same entry and leaves it unchanged', async () => {
    await joinWaitlist({ email: 'itest-sam@example.com', name: 'Sam', marketingEmailOptIn: false })
    const again = await joinWaitlist({ email: 'ITEST-SAM@Example.com', name: 'Other', marketingEmailOptIn: true })
    expect(again.created).toBe(false)
    const found = await rows('itest-sam@example.com')
    expect(found).toHaveLength(1)
    expect(found[0].marketing_email_opt_in).toBe(false)
    expect(found[0].name).toBe('Sam')
  })

  it('stores an empty name as null', async () => {
    await joinWaitlist({ email: 'itest-noname@example.com', name: '  ', marketingEmailOptIn: true })
    const found = await rows('itest-noname@example.com')
    expect(found[0].name).toBeNull()
    expect(found[0].marketing_email_opt_in).toBe(true)
  })

  it('leaveWaitlist with a valid token deletes the entry', async () => {
    await joinWaitlist({ email: 'itest-leave@example.com', name: 'Lee', marketingEmailOptIn: false })
    const status = await leaveWaitlist(signWaitlistLeaveToken('itest-leave@example.com'))
    expect(status).toBe('removed')
    expect(await rows('itest-leave@example.com')).toHaveLength(0)
  })

  it('leaveWaitlist with a tampered token deletes nothing', async () => {
    await joinWaitlist({ email: 'itest-keep@example.com', name: 'Kay', marketingEmailOptIn: false })
    const token = signWaitlistLeaveToken('itest-keep@example.com')
    const status = await leaveWaitlist(token.slice(0, -2) + 'xx')
    expect(status).toBe('invalid')
    expect(await rows('itest-keep@example.com')).toHaveLength(1)
  })

  it('leaveWaitlist is idempotent for a valid token whose entry is already gone', async () => {
    const status = await leaveWaitlist(signWaitlistLeaveToken('itest-nobody@example.com'))
    expect(status).toBe('removed')
  })

  describe('leaving as a notice recipient (a User with no Invite)', () => {
    const addUser = async (name: string) =>
      pool.query('INSERT INTO users (username, email) VALUES ($1, $2)', [`itest-lv-${name}`, `itest-lv-${name}@example.com`])
    const deletedAt = async (name: string) =>
      (await pool.query('SELECT date_deleted FROM users WHERE username = $1', [`itest-lv-${name}`])).rows[0].date_deleted as Date | null

    it('deactivates the account, and says it will beforehand', async () => {
      await addUser('pat')
      const token = signWaitlistLeaveToken('itest-lv-pat@example.com')
      expect(await leaveDeactivatesAccount(token)).toBe(true)
      expect(await deletedAt('pat')).toBeNull()

      expect(await leaveWaitlist(token)).toBe('removed')
      expect(await deletedAt('pat')).toBeInstanceOf(Date)
    })

    it('does not deactivate a User who has an Invite', async () => {
      await addUser('invited')
      await pool.query("INSERT INTO invites (email, code_hash) VALUES ('itest-lv-invited@example.com', $1)", ['0'.repeat(64)])
      const token = signWaitlistLeaveToken('itest-lv-invited@example.com')
      expect(await leaveDeactivatesAccount(token)).toBe(false)
      await leaveWaitlist(token)
      expect(await deletedAt('invited')).toBeNull()
    })

    it('does not deactivate anyone for a plain Waitlist Entry, and never for a tampered token', async () => {
      await joinWaitlist({ email: 'itest-lv-plain@example.com', name: null, marketingEmailOptIn: false })
      expect(await leaveDeactivatesAccount(signWaitlistLeaveToken('itest-lv-plain@example.com'))).toBe(false)

      await addUser('safe')
      const token = signWaitlistLeaveToken('itest-lv-safe@example.com')
      expect(await leaveDeactivatesAccount(token.slice(0, -2) + 'xx')).toBe(false)
      expect(await leaveWaitlist(token.slice(0, -2) + 'xx')).toBe('invalid')
      expect(await deletedAt('safe')).toBeNull()
    })
  })

  describe('marketing opt-out when leaving', () => {
    const addInvited = async (name: string, optIn: boolean) => {
      await pool.query('INSERT INTO users (username, email, marketing_email_opt_in) VALUES ($1, $2, $3)', [`itest-lv-${name}`, `itest-lv-${name}@example.com`, optIn])
      await pool.query('INSERT INTO invites (email, code_hash) VALUES ($1, $2)', [`itest-lv-${name}@example.com`, name.padEnd(64, 'f')])
    }
    const user = async (name: string) =>
      (await pool.query('SELECT marketing_email_opt_in, date_deleted, username FROM users WHERE username = $1', [`itest-lv-${name}`])).rows[0]
    const tok = (name: string) => signWaitlistLeaveToken(`itest-lv-${name}@example.com`)

    it('offers the opt-out only to an active, invited account that is opted in', async () => {
      await addInvited('in', true)
      await addInvited('out', false)
      await pool.query("INSERT INTO users (username, email, marketing_email_opt_in) VALUES ('itest-lv-leaving', 'itest-lv-leaving@example.com', true)")
      expect(await leaveOffersMarketingOptOut(tok('in'))).toBe(true)
      expect(await leaveOffersMarketingOptOut(tok('out'))).toBe(false)
      // leaving would deactivate this one, so the box is not offered
      expect(await leaveOffersMarketingOptOut(tok('leaving'))).toBe(false)
      // no account at all
      expect(await leaveOffersMarketingOptOut(tok('nobody'))).toBe(false)
      expect(await leaveOffersMarketingOptOut(tok('in').slice(0, -2) + 'xx')).toBe(false)
    })

    it('turns off only marketing_email_opt_in when optOutMarketing is true (any email casing)', async () => {
      await addInvited('yes', true)
      await pool.query("UPDATE users SET email = 'ITest-LV-Yes@Example.com' WHERE username = 'itest-lv-yes'")
      const before = await user('yes')
      expect(await leaveWaitlist(tok('yes'), { optOutMarketing: true })).toBe('removed')
      const after = await user('yes')
      expect(after.marketing_email_opt_in).toBe(false)
      expect(after.date_deleted).toBeNull()
      expect(after.username).toBe(before.username)
    })

    it('leaves the opt-in as is when the box is unchecked or no option is given', async () => {
      await addInvited('no', true)
      await leaveWaitlist(tok('no'), { optOutMarketing: false })
      expect((await user('no')).marketing_email_opt_in).toBe(true)
      await leaveWaitlist(tok('no'))
      expect((await user('no')).marketing_email_opt_in).toBe(true)
    })

    it('does nothing to the user for a tampered token, even with optOutMarketing', async () => {
      await addInvited('safe2', true)
      expect(await leaveWaitlist(tok('safe2').slice(0, -2) + 'xx', { optOutMarketing: true })).toBe('invalid')
      expect((await user('safe2')).marketing_email_opt_in).toBe(true)
    })

    it('still removes the entry and works for an email with no account', async () => {
      await joinWaitlist({ email: 'itest-lv-nobody@example.com', name: null, marketingEmailOptIn: true })
      expect(await leaveWaitlist(tok('nobody'), { optOutMarketing: true })).toBe('removed')
      expect(await rows('itest-lv-nobody@example.com')).toHaveLength(0)
    })
  })
})
