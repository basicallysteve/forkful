import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { optOutMarketingByEmail } from '@/lib/waitlistUnsubscribe'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

describe('optOutMarketingByEmail (#384)', () => {
  const pool = new Pool({ connectionString })
  const email = 'itest-unsub-jane@example.com'

  const cleanup = async () => {
    await pool.query("DELETE FROM waitlist_entries WHERE email LIKE 'itest-unsub-%'")
    await pool.query("DELETE FROM users WHERE username LIKE 'itest-unsub-%'")
  }
  beforeEach(async () => {
    await cleanup()
    await pool.query('INSERT INTO waitlist_entries (email, marketing_email_opt_in) VALUES ($1, true)', [email])
    await pool.query('INSERT INTO users (username, email, marketing_email_opt_in) VALUES ($1, $2, true)', ['itest-unsub-jane', email.toUpperCase()])
    await pool.query('INSERT INTO users (username, email, marketing_email_opt_in) VALUES ($1, $2, true)', ['itest-unsub-other', 'itest-unsub-other@example.com'])
  })
  afterEach(cleanup)
  afterAll(() => pool.end())

  const flags = async () => ({
    entry: (await pool.query('SELECT marketing_email_opt_in AS v FROM waitlist_entries WHERE email = $1', [email])).rows[0].v as boolean,
    user: (await pool.query("SELECT marketing_email_opt_in AS v FROM users WHERE username = 'itest-unsub-jane'")).rows[0].v as boolean,
    other: (await pool.query("SELECT marketing_email_opt_in AS v FROM users WHERE username = 'itest-unsub-other'")).rows[0].v as boolean,
  })

  it('turns off the entry and the user (case-insensitive) and nobody else', async () => {
    expect(await optOutMarketingByEmail(email)).toEqual({ entries: 1, users: 1 })
    expect(await flags()).toEqual({ entry: false, user: false, other: true })
  })

  it('is idempotent: a repeat changes nothing further', async () => {
    await optOutMarketingByEmail(email)
    expect(await optOutMarketingByEmail(email)).toEqual({ entries: 0, users: 0 })
    expect(await flags()).toEqual({ entry: false, user: false, other: true })
  })

  it('an unknown email changes nothing', async () => {
    expect(await optOutMarketingByEmail('itest-unsub-nobody@example.com')).toEqual({ entries: 0, users: 0 })
    expect(await flags()).toEqual({ entry: true, user: true, other: true })
  })
})
