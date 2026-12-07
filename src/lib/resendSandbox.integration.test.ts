import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { sendInviteEmail } from '@/lib/email'
import { addContact, removeContact } from '@/lib/resendContacts'

// Runs only against a FetchSandbox Resend twin (`bun sandbox:resend` locally, provisioned in CI).
// Asserts the twin accepts the calls, not real delivery. Never touches the live Resend account:
// a non-production env and a non-default RESEND_BASE_URL are both required.
const twinConfigured =
  process.env.VERCEL_ENV !== 'production' &&
  !!process.env.RESEND_SANDBOX_API_KEY &&
  !!process.env.RESEND_BASE_URL &&
  !/^https:\/\/api\.resend\.com\/*$/i.test(process.env.RESEND_BASE_URL)

describe.skipIf(!twinConfigured)('Resend sandbox twin', () => {
  // addContact now signs the leave_url link, which needs a secret.
  beforeEach(() => { vi.stubEnv('AUTH_SECRET', 'itest-secret') })
  afterEach(() => { vi.unstubAllEnvs() })

  it('accepts an email through deliver() (no error thrown)', async () => {
    await expect(sendInviteEmail({ to: 'itest-resend-sandbox@example.com', code: 'itest-code' })).resolves.toBeUndefined()
  })

  it('adds, then removes, a contact', async () => {
    const email = 'itest-resend-sandbox-contact@example.com'
    expect(await addContact({ email, name: 'ITest' })).toBe('added')
    // The twin does not look contacts up by email (get returns not_found), so a repeat add is 'added'
    // there but 'exists' on the live API. Either way it must not throw.
    expect(['added', 'exists']).toContain(await addContact({ email }))
    // Same reason: the twin cannot find the contact by email, so removal is 'not-found' there.
    expect(['removed', 'not-found']).toContain(await removeContact(email))
  })
})
