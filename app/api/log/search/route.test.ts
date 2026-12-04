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

  it('passes the user and the query through and returns the three groups', async () => {
    ;(getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    ;(searchLoggables as Mock).mockResolvedValue({ pantry: [{ pantryItemId: 3 }], foods: [{ id: 1 }], products: [] })
    const res = await get('?q=oat')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ pantry: [{ pantryItemId: 3 }], foods: [{ id: 1 }], products: [] })
    expect(searchLoggables).toHaveBeenCalledWith(7, 'oat', undefined, undefined)
  })

  it('passes the slot through', async () => {
    ;(getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    ;(searchLoggables as Mock).mockResolvedValue({ suggested: [], pantry: [], foods: [], products: [] })
    await get('?q=&slot=Lunch')
    expect(searchLoggables).toHaveBeenCalledWith(7, '', 'Lunch', undefined)
  })

  it('passes the client local today through', async () => {
    ;(getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    ;(searchLoggables as Mock).mockResolvedValue({ suggested: [], pantry: [], foods: [], products: [] })
    await get('?q=&slot=Lunch&today=2026-12-04')
    expect(searchLoggables).toHaveBeenCalledWith(7, '', 'Lunch', '2026-12-04')
  })

  it('treats a missing q as an empty query', async () => {
    ;(getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    ;(searchLoggables as Mock).mockResolvedValue({ pantry: [], foods: [], products: [] })
    await get()
    expect(searchLoggables).toHaveBeenCalledWith(7, '', undefined, undefined)
  })
})
