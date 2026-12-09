import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/db', () => ({ db: {} }))

import { isAdmin as fromAccess } from '@/lib/access'
import { isAdmin as fromAuth } from '@/lib/auth'

describe('isAdmin (single definition)', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is the same function from both import paths', () => {
    expect(fromAccess).toBeTypeOf('function')
    expect(fromAuth).toBe(fromAccess)
  })

  it('is true only for ADMIN_USER_ID', () => {
    vi.stubEnv('ADMIN_USER_ID', '7')
    expect(fromAccess(7)).toBe(true)
    expect(fromAccess(8)).toBe(false)
  })

  it('is false for everyone when ADMIN_USER_ID is unset', () => {
    vi.stubEnv('ADMIN_USER_ID', undefined)
    expect(fromAccess(7)).toBe(false)
  })
})
