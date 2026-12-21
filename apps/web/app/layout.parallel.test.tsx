import { describe, it, expect, vi } from 'vitest'

// #625: the invite-only flag read must not wait for the session lookup (they are independent), so
// the layout does not serialise two round trips before the first byte.
const { getSessionUser, isInviteOnly } = vi.hoisted(() => ({
  getSessionUser: vi.fn(() => new Promise(() => {})),
  isInviteOnly: vi.fn(async () => true),
}))
vi.mock('@/lib/auth', () => ({ getSessionUser }))
vi.mock('@/lib/inviteOnly', () => ({ isInviteOnly }))
vi.mock('./ClientLayout', () => ({ default: () => null }))
vi.mock('primereact/resources/themes/lara-dark-blue/theme.css', () => ({}))
vi.mock('primereact/resources/primereact.min.css', () => ({}))
vi.mock('primeicons/primeicons.css', () => ({}))
vi.mock('./globals.scss', () => ({}))

describe('RootLayout', () => {
  it('reads the invite-only flag while the session lookup is still pending', async () => {
    const { default: RootLayout } = await import('./layout')
    void RootLayout({ children: null })
    await Promise.resolve()
    expect(getSessionUser).toHaveBeenCalled()
    expect(isInviteOnly).toHaveBeenCalled()
  })
})
