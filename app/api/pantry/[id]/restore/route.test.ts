import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { POST } from './route'
import { restorePantryItem } from '@/lib/pantry'
import { getSessionUser } from '@/lib/auth'

vi.mock('@/lib/pantry', () => ({ restorePantryItem: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({
  taskRunner: { run: (fn: () => unknown) => fn() },
}))

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const request = () => new Request('http://localhost/api/pantry/3/restore', { method: 'POST' })

beforeEach(() => vi.clearAllMocks())

describe('POST /api/pantry/[id]/restore', () => {
  it('returns 401 without a session', async () => {
    (getSessionUser as Mock).mockResolvedValue(null)
    const res = await POST(request(), params('3'))
    expect(res.status).toBe(401)
    expect(restorePantryItem).not.toHaveBeenCalled()
  })

  it('returns 400 for a bad id', async () => {
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    const res = await POST(request(), params('abc'))
    expect(res.status).toBe(400)
  })

  it('returns 404 when the item is not the signed-in user\'s', async () => {
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (restorePantryItem as Mock).mockResolvedValue(null)
    const res = await POST(request(), params('3'))
    expect(res.status).toBe(404)
    expect(restorePantryItem).toHaveBeenCalledWith(3, 7)
  })

  it('restores the item and returns it', async () => {
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (restorePantryItem as Mock).mockResolvedValue({ id: 3 })
    const res = await POST(request(), params('3'))
    expect(res.status).toBe(200)
    expect((await res.json()).id).toBe(3)
  })
})
