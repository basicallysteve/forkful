import { describe, it, expect, vi, beforeEach } from 'vitest'

const loginView = vi.hoisted(() => vi.fn(() => null))
vi.mock('@/views/Login/Login', () => ({ default: loginView }))

const getSessionUser = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth', () => ({ getSessionUser }))

const redirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
)
vi.mock('next/navigation', () => ({ redirect }))

import LoginPage from './page'

describe('/login page', () => {
  beforeEach(() => {
    getSessionUser.mockReset()
    redirect.mockClear()
    getSessionUser.mockResolvedValue(null)
  })

  it('passes the existing-account flag from ?existing-account=1', async () => {
    const el = await LoginPage({ searchParams: Promise.resolve({ 'existing-account': '1' }) })
    expect(el.props.existingAccount).toBe(true)
  })

  it('does not set the flag otherwise', async () => {
    const el = await LoginPage({ searchParams: Promise.resolve({}) })
    expect(el.props.existingAccount).toBe(false)
  })

  it('passes the signed-out flag from ?signedOut=1 (a web session cut off by a password change or reset)', async () => {
    const el = await LoginPage({ searchParams: Promise.resolve({ signedOut: '1' }) })
    expect(el.props.signedOut).toBe(true)
  })

  it('does not set the signed-out flag otherwise, or for another value', async () => {
    expect((await LoginPage({ searchParams: Promise.resolve({}) })).props.signedOut).toBe(false)
    expect((await LoginPage({ searchParams: Promise.resolve({ signedOut: '0' }) })).props.signedOut).toBe(false)
  })

  it('redirects a signed-in user to the home page', async () => {
    getSessionUser.mockResolvedValue({ id: 1 })
    await expect(LoginPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT:/')
    expect(redirect).toHaveBeenCalledWith('/')
  })

  it('redirects a signed-in user to the home page even with ?existing-account=1', async () => {
    getSessionUser.mockResolvedValue({ id: 1 })
    await expect(
      LoginPage({ searchParams: Promise.resolve({ 'existing-account': '1' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/')
  })

  it('does not redirect a signed-out user', async () => {
    await LoginPage({ searchParams: Promise.resolve({}) })
    expect(redirect).not.toHaveBeenCalled()
  })
})
