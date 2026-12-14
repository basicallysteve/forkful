import { describe, it, expect, vi } from 'vitest'

const loginView = vi.hoisted(() => vi.fn(() => null))
vi.mock('@/views/Login/Login', () => ({ default: loginView }))

import LoginPage from './page'

describe('/login page', () => {
  it('passes the existing-account flag from ?existing-account=1', async () => {
    const el = await LoginPage({ searchParams: Promise.resolve({ 'existing-account': '1' }) })
    expect(el.props.existingAccount).toBe(true)
  })

  it('does not set the flag otherwise', async () => {
    const el = await LoginPage({ searchParams: Promise.resolve({}) })
    expect(el.props.existingAccount).toBe(false)
  })
})
