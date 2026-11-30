import { describe, it, expect, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import {
  checkWaitlistRateLimit,
  waitlistEmailCapReached,
  waitlistEmailKey,
  waitlistIpKey,
  WAITLIST_EMAIL_CAP,
  WAITLIST_EMAIL_LIMIT,
  WAITLIST_IP_LIMIT,
} from './waitlistLimits'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

const IPS = ['192.0.2.101', '192.0.2.102', '192.0.2.103']
const EMAILS = Array.from({ length: 12 }, (_, i) => `itest-limit-${i}@example.com`)

afterEach(async () => {
  const keys = [...IPS.map(waitlistIpKey), ...EMAILS.map(waitlistEmailKey)]
  await pool.query('DELETE FROM login_attempts WHERE ip_address = ANY($1)', [keys])
  await pool.query("DELETE FROM waitlist_entries WHERE email LIKE 'itest-limit-%'")
})
afterAll(async () => { await pool.end() })

describe('checkWaitlistRateLimit', () => {
  it('allows N requests from one IP in the window and limits the next', async () => {
    for (let i = 0; i < WAITLIST_IP_LIMIT; i++) {
      expect(await checkWaitlistRateLimit({ ip: IPS[0], email: EMAILS[i] })).toEqual({ limited: false })
    }
    expect(await checkWaitlistRateLimit({ ip: IPS[0], email: EMAILS[WAITLIST_IP_LIMIT] })).toEqual({ limited: true })
  })

  it('does not limit a different IP', async () => {
    for (let i = 0; i < WAITLIST_IP_LIMIT; i++) await checkWaitlistRateLimit({ ip: IPS[0], email: EMAILS[i] })
    expect(await checkWaitlistRateLimit({ ip: IPS[1], email: EMAILS[WAITLIST_IP_LIMIT] })).toEqual({ limited: false })
  })

  it('limits one email across different IPs, whatever its casing', async () => {
    for (let i = 0; i < WAITLIST_EMAIL_LIMIT; i++) {
      expect(await checkWaitlistRateLimit({ ip: IPS[i % 3], email: i === 1 ? EMAILS[0].toUpperCase() : EMAILS[0] })).toEqual({ limited: false })
    }
    expect(await checkWaitlistRateLimit({ ip: IPS[2], email: ` ${EMAILS[0]} ` })).toEqual({ limited: true })
    expect(await checkWaitlistRateLimit({ ip: IPS[2], email: EMAILS[1] })).toEqual({ limited: false })
  })

  it('skips the IP bucket when the IP is unknown but still limits per email', async () => {
    for (let i = 0; i < WAITLIST_IP_LIMIT + 2; i++) {
      expect(await checkWaitlistRateLimit({ ip: null, email: EMAILS[i] })).toEqual({ limited: false })
    }
    for (let i = 0; i < WAITLIST_EMAIL_LIMIT; i++) await checkWaitlistRateLimit({ ip: null, email: EMAILS[11] })
    expect(await checkWaitlistRateLimit({ ip: null, email: EMAILS[11] })).toEqual({ limited: true })
  })

  it('stores only hashed keys, never the raw IP or email', async () => {
    await checkWaitlistRateLimit({ ip: IPS[0], email: EMAILS[0] })
    const { rows } = await pool.query('SELECT ip_address FROM login_attempts WHERE ip_address = ANY($1)', [[waitlistIpKey(IPS[0]), waitlistEmailKey(EMAILS[0])]])
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.ip_address.length).toBeLessThanOrEqual(45)
      expect(row.ip_address).not.toContain('itest')
      expect(row.ip_address).not.toBe(IPS[0])
    }
    const { rows: byRawIp } = await pool.query('SELECT 1 FROM login_attempts WHERE ip_address = $1', [IPS[0]])
    expect(byRawIp).toHaveLength(0)
  })

  it('does not record a request that was limited', async () => {
    for (let i = 0; i < WAITLIST_IP_LIMIT + 3; i++) await checkWaitlistRateLimit({ ip: IPS[0], email: EMAILS[i] })
    const { rows } = await pool.query('SELECT 1 FROM login_attempts WHERE ip_address = $1', [waitlistIpKey(IPS[0])])
    expect(rows).toHaveLength(WAITLIST_IP_LIMIT)
  })
})

describe('waitlistEmailCapReached', () => {
  // Entries are dated in 2099 so only these rows fall inside the window being asked about.
  const now = new Date('2099-06-01T12:00:00Z')
  async function addEntries(from: number, to: number) {
    for (let i = from; i < to; i++) {
      await pool.query('INSERT INTO waitlist_entries (email, date_added) VALUES ($1, $2)', [EMAILS[i], new Date('2099-06-01T11:30:00Z')])
    }
  }

  it('is false up to the cap and true beyond it', async () => {
    await addEntries(0, WAITLIST_EMAIL_CAP)
    expect(await waitlistEmailCapReached(now)).toBe(false)
    await addEntries(WAITLIST_EMAIL_CAP, WAITLIST_EMAIL_CAP + 1)
    expect(await waitlistEmailCapReached(now)).toBe(true)
  })

  it('ignores entries older than the window', async () => {
    for (let i = 0; i < 8; i++) {
      await pool.query('INSERT INTO waitlist_entries (email, date_added) VALUES ($1, $2)', [EMAILS[i], new Date('2099-06-01T09:00:00Z')])
    }
    expect(await waitlistEmailCapReached(now)).toBe(false)
  })
})
