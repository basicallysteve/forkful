import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { leaveWaitlist, signWaitlistLeaveToken } from '@/lib/waitlist'
import { selectResend } from '@/lib/resendClient'

// Runs only against a FetchSandbox Resend twin (`bun sandbox:resend` locally, provisioned in CI),
// with the same guard as resendSandbox.integration.test.ts. Never touches the live Resend account.
const twinConfigured =
  process.env.VERCEL_ENV !== 'production' &&
  !!process.env.RESEND_SANDBOX_API_KEY &&
  !!process.env.RESEND_BASE_URL &&
  !/^https:\/\/api\.resend\.com\/*$/i.test(process.env.RESEND_BASE_URL)

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

type TwinContact = { id: string; email: string }

describe.skipIf(!twinConfigured)('leaving the waitlist against the Resend twin (#599)', () => {
  const pool = new Pool({ connectionString })
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

  // The twin cannot look a contact up by email, so read its contact list.
  async function twinContacts(): Promise<TwinContact[]> {
    const { resend } = selectResend({ requireTwin: true })
    const listed = await resend!.contacts.list()
    return (listed.data as { data?: TwinContact[] } | null)?.data ?? []
  }
  const hasContact = async (email: string) => (await twinContacts()).some((c) => c.email.toLowerCase() === email)
  // The twin cannot remove a contact by email either (it answers not_found), so the contact never
  // disappears from its list. Assert on the removal request the app sends instead. It runs after
  // the response, so poll briefly.
  const deleteCalls: string[] = []
  async function removalRequested(email: string) {
    const needle = `/contacts/${email}`
    for (let i = 0; i < 20 && !deleteCalls.some((u) => u.includes(needle)); i++) await sleep(100)
    return deleteCalls.some((u) => u.includes(needle))
  }

  beforeAll(() => {
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
  })
  beforeEach(() => {
    deleteCalls.length = 0
    const real = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
      if (method === 'DELETE') deleteCalls.push(input instanceof Request ? input.url : String(input))
      return real(input, init)
    })
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await pool.query("DELETE FROM waitlist_entries WHERE email LIKE 'itest-lvtwin-%'")
    await pool.query("DELETE FROM invites WHERE email LIKE 'itest-lvtwin-%'")
    await pool.query("DELETE FROM users WHERE username LIKE 'itest-lvtwin-%'")
    const { resend } = selectResend({ requireTwin: true })
    for (const c of await twinContacts()) {
      if (c.email.startsWith('itest-lvtwin-')) await resend!.contacts.remove({ id: c.id })
    }
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await pool.end()
  })

  async function seed(name: string) {
    const email = `itest-lvtwin-${name}@example.com`
    await pool.query('INSERT INTO waitlist_entries (email, marketing_email_opt_in) VALUES ($1, true)', [email])
    await pool.query('INSERT INTO users (username, email, marketing_email_opt_in) VALUES ($1, $2, true)', [`itest-lvtwin-${name}`, email])
    await pool.query('INSERT INTO invites (email, code_hash) VALUES ($1, $2)', [email, `lvtwin${name}`.padEnd(64, 'a')])
    const { resend } = selectResend({ requireTwin: true })
    await resend!.contacts.create({ email })
    expect(await hasContact(email)).toBe(true)
    return email
  }
  const optIn = async (name: string) =>
    (await pool.query('SELECT marketing_email_opt_in FROM users WHERE username = $1', [`itest-lvtwin-${name}`])).rows[0].marketing_email_opt_in as boolean

  it('optOutMarketing true: turns the opt-in off and the contact removal is sent to the twin', async () => {
    const email = await seed('yes')
    expect(await leaveWaitlist(signWaitlistLeaveToken(email), { optOutMarketing: true })).toBe('removed')
    expect(await optIn('yes')).toBe(false)
    expect(await removalRequested(email)).toBe(true)
  })

  it('optOutMarketing false: leaves the opt-in on (the leave still removes the waitlist contact)', async () => {
    const email = await seed('no')
    expect(await leaveWaitlist(signWaitlistLeaveToken(email), { optOutMarketing: false })).toBe('removed')
    expect(await optIn('no')).toBe(true)
    expect(await removalRequested(email)).toBe(true)
  })
})
