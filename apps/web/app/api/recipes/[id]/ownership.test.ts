import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/recipes', () => ({
  loadOwnedRecipe: vi.fn(),
  updateRecipe: vi.fn(),
  deleteRecipe: vi.fn(),
  createRecipeStep: vi.fn(),
  reorderRecipeSteps: vi.fn(),
  updateRecipeStep: vi.fn(),
  deleteRecipeStep: vi.fn(),
}))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: <T,>(fn: () => Promise<T>) => fn() } }))

import { PUT, DELETE } from './route'
import { POST as stepsPost, PATCH as stepsPatch } from './steps/route'
import { PUT as stepPut, DELETE as stepDelete } from './steps/[stepId]/route'
import { getSessionUser } from '@/lib/auth'
import { loadOwnedRecipe, updateRecipe, deleteRecipe, createRecipeStep, reorderRecipeSteps, updateRecipeStep, deleteRecipeStep } from '@/lib/recipes'

const req = (method: string, body: unknown = {}) =>
  new Request('http://localhost/api/recipes/abc', { method, body: JSON.stringify(body) })
const params = { params: Promise.resolve({ id: 'abc' }) }
const stepParams = { params: Promise.resolve({ id: 'abc', stepId: '3' }) }

const writes = () => [updateRecipe, deleteRecipe, createRecipeStep, reorderRecipeSteps, updateRecipeStep, deleteRecipeStep]

const routes: [string, () => Promise<Response>][] = [
  ['PUT /api/recipes/[id]', () => PUT(req('PUT', { name: 'ITest' }), params)],
  ['DELETE /api/recipes/[id]', () => DELETE(req('DELETE'), params)],
  ['POST steps', () => stepsPost(req('POST', { content: 'x' }), params)],
  ['PATCH steps', () => stepsPatch(req('PATCH', { orderedIds: [1] }), params)],
  ['PUT step', () => stepPut(req('PUT', { content: 'x' }), stepParams)],
  ['DELETE step', () => stepDelete(req('DELETE'), stepParams)],
]

describe.each(routes)('%s ownership', (_name, call) => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset().mockResolvedValue({ userId: 1 } as never)
    vi.mocked(loadOwnedRecipe).mockReset()
    for (const w of writes()) vi.mocked(w).mockReset().mockResolvedValue({ id: 5 } as never)
  })

  it.each([[401, 'Unauthorized'], [403, 'Forbidden'], [404, 'Not found']])('answers %i and writes nothing', async (status, error) => {
    vi.mocked(loadOwnedRecipe).mockResolvedValue({ status, error } as never)
    const res = await call()
    expect(res.status).toBe(status)
    expect((await res.json()).error).toBe(error)
    for (const w of writes()) expect(w).not.toHaveBeenCalled()
  })

  it('asks loadOwnedRecipe with the short id and the session', async () => {
    vi.mocked(loadOwnedRecipe).mockResolvedValue({ recipe: { id: 5, userId: 1 } } as never)
    await call()
    expect(loadOwnedRecipe).toHaveBeenCalledWith('abc', { userId: 1 })
  })

  it('writes for the recipe loadOwnedRecipe returned', async () => {
    vi.mocked(loadOwnedRecipe).mockResolvedValue({ recipe: { id: 5, userId: 1 } } as never)
    const res = await call()
    expect(res.status).toBeLessThan(300)
    expect(writes().some((w) => vi.mocked(w).mock.calls.length > 0)).toBe(true)
  })
})
