import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'

const providerProps = vi.fn()
vi.mock('next-auth/react', () => ({
  SessionProvider: (props: { children: React.ReactNode }) => {
    providerProps({ session: (props as { session?: unknown }).session })
    return props.children
  },
  useSession: () => ({ data: null, status: 'unauthenticated', update: vi.fn() }),
}))
vi.mock('@/components/ThemedLogo', () => ({ default: () => null }))
vi.mock('@/components/ToolBar', () => ({ default: () => null }))
vi.mock('@vercel/analytics/next', () => ({ Analytics: () => null }))
vi.mock('@vercel/speed-insights/next', () => ({ SpeedInsights: () => null }))

import ClientLayout from './ClientLayout'

const session = { user: { id: '7', name: 'sam' }, expires: '2099-01-01T00:00:00.000Z' }

beforeEach(() => providerProps.mockClear())

describe('ClientLayout seeds SessionProvider with the server session (#449)', () => {
  it('hands the signed-in session to the app shell so no client fetch is needed on mount', () => {
    render(<ClientLayout isLoggedIn username="sam" inviteOnly={false} session={session}>x</ClientLayout>)
    expect(providerProps).toHaveBeenCalledWith({ session })
  })

  it('hands null to the marketing shell (defined, so the provider does not fetch)', () => {
    render(<ClientLayout isLoggedIn={false} username={null} inviteOnly={false} session={null}>x</ClientLayout>)
    expect(providerProps).toHaveBeenCalledWith({ session: null })
  })
})
