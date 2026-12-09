import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { GET } from './route'
import { getSessionUser } from '@/lib/auth'
import { getLoggedDates } from '@/lib/foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/foodLog', () => ({ getLoggedDates: vi.fn() }))

function get(query: string) {
  return GET(new Request(`http://localhost/api/log/days${query}`))
}

describe('GET /api/log/days', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (getLoggedDates as Mock).mockResolvedValue(['2026-12-01', '2026-12-03'])
  })

  it('returns 401 when signed out', async () => {
    (getSessionUser as Mock).mockResolvedValue(null)
    const res = await get('?from=2026-12-01&to=2026-12-31')
    expect(res.status).toBe(401)
    expect(getLoggedDates).not.toHaveBeenCalled()
  })

  it.each([
    ['missing from', '?to=2026-12-31'],
    ['missing to', '?from=2026-12-01'],
    ['a malformed date', '?from=12/01/2026&to=2026-12-31'],
    ['an impossible date', '?from=2026-02-30&to=2026-03-31'],
    ['from after to', '?from=2026-12-31&to=2026-12-01'],
    ['a range over 62 days', '?from=2026-01-01&to=2026-12-31'],
  ])('returns 400 for %s', async (_label, query) => {
    const res = await get(query)
    expect(res.status).toBe(400)
    expect(getLoggedDates).not.toHaveBeenCalled()
  })

  it("returns the signed-in user's dates only", async () => {
    const res = await get('?from=2026-12-01&to=2026-12-31')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ dates: ['2026-12-01', '2026-12-03'] })
    expect(getLoggedDates).toHaveBeenCalledWith(7, '2026-12-01', '2026-12-31')
  })
})
