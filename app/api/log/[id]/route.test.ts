import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { DELETE } from './route'
import { POST as RESTORE } from './restore/route'
import { getSessionUser } from '@/lib/auth'
import { deleteFoodLogEntry, restoreFoodLogEntry } from '@/lib/foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/foodLog', () => ({ deleteFoodLogEntry: vi.fn(), restoreFoodLogEntry: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({
  taskRunner: { run: vi.fn((fn: () => unknown) => fn()) },
}))

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const req = (method: string) => new Request('http://localhost/api/log/5', { method })

describe('DELETE /api/log/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (deleteFoodLogEntry as Mock).mockResolvedValue(true)
  })

  it('returns 401 when signed out and deletes nothing', async () => {
    (getSessionUser as Mock).mockResolvedValue(null)
    const res = await DELETE(req('DELETE'), params('5'))
    expect(res.status).toBe(401)
    expect(deleteFoodLogEntry).not.toHaveBeenCalled()
  })

  it.each(['abc', '0', '-3', '1.5'])('returns 400 for id %s', async (id) => {
    const res = await DELETE(req('DELETE'), params(id))
    expect(res.status).toBe(400)
    expect(deleteFoodLogEntry).not.toHaveBeenCalled()
  })

  it('soft-deletes the entry for the signed-in user and returns 204', async () => {
    const res = await DELETE(req('DELETE'), params('5'))
    expect(res.status).toBe(204)
    expect(deleteFoodLogEntry).toHaveBeenCalledWith(5, 7)
  })

  it('returns 404 when the entry is missing or belongs to someone else', async () => {
    (deleteFoodLogEntry as Mock).mockResolvedValue(false)
    const res = await DELETE(req('DELETE'), params('5'))
    expect(res.status).toBe(404)
  })
})

describe('POST /api/log/[id]/restore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (restoreFoodLogEntry as Mock).mockResolvedValue({ id: 5, calories: 120 })
  })

  it('returns 401 when signed out and restores nothing', async () => {
    (getSessionUser as Mock).mockResolvedValue(null)
    const res = await RESTORE(req('POST'), params('5'))
    expect(res.status).toBe(401)
    expect(restoreFoodLogEntry).not.toHaveBeenCalled()
  })

  it('returns 400 for a bad id', async () => {
    const res = await RESTORE(req('POST'), params('x'))
    expect(res.status).toBe(400)
  })

  it('restores the entry for the signed-in user and returns it', async () => {
    const res = await RESTORE(req('POST'), params('5'))
    expect(res.status).toBe(200)
    expect(restoreFoodLogEntry).toHaveBeenCalledWith(5, 7)
    expect((await res.json()).id).toBe(5)
  })

  it('returns 404 when there is nothing of the user\'s to restore', async () => {
    (restoreFoodLogEntry as Mock).mockResolvedValue(null)
    const res = await RESTORE(req('POST'), params('5'))
    expect(res.status).toBe(404)
  })
})
