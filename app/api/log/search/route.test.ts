import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { GET } from './route'
import { getSessionUser } from '@/lib/auth'
import { searchLoggables } from '@/lib/foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/foodLog', () => ({ searchLoggables: vi.fn() }))

function get(query = '') {
  return GET(new Request(`http://localhost/api/log/search${query}`))
}

describe('GET /api/log/search', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when signed out, without searching', async () => {
    ;(getSessionUser as Mock).mockResolvedValue(null)
    const res = await get('?q=oat')
    expect(res.status).toBe(401)
    expect(searchLoggables).not.toHaveBeenCalled()
  })

  it('passes the user and the query through and returns both groups', async () => {
    ;(getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    ;(searchLoggables as Mock).mockResolvedValue({ foods: [{ id: 1, inPantry: true }], products: [] })
    const res = await get('?q=oat')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ foods: [{ id: 1, inPantry: true }], products: [] })
    expect(searchLoggables).toHaveBeenCalledWith(7, 'oat')
  })

  it('treats a missing q as an empty query', async () => {
    ;(getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    ;(searchLoggables as Mock).mockResolvedValue({ foods: [], products: [] })
    await get()
    expect(searchLoggables).toHaveBeenCalledWith(7, '')
  })
})
