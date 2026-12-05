import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn().mockResolvedValue({ userId: 1 }) }))
vi.mock('@/lib/recipes', () => ({
  getRecipeByShortId: vi.fn(),
  loadOwnedRecipe: vi.fn(),
  getRecipeSteps: vi.fn(),
  createRecipeStep: vi.fn(),
  createRecipeSteps: vi.fn(async () => []),
  reorderRecipeSteps: vi.fn(),
}))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: <T,>(fn: () => Promise<T>) => fn() } }))

import { POST } from './route'
import { loadOwnedRecipe, createRecipeSteps } from '@/lib/recipes'

function post(body: unknown) {
  return POST(
    new Request('http://localhost/api/recipes/abc/steps', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: 'abc' }) },
  )
}

describe('POST /api/recipes/[id]/steps bulk body (#583)', () => {
  beforeEach(() => {
    vi.mocked(loadOwnedRecipe).mockReset().mockResolvedValue({ recipe: { id: 5, userId: 1 } } as never)
    vi.mocked(createRecipeSteps).mockClear()
  })

  it('creates an ordered list with 201', async () => {
    const res = await post({ steps: [{ content: '<p>a</p>' }, { content: '<p>b</p>' }] })
    expect(res.status).toBe(201)
    expect(createRecipeSteps).toHaveBeenCalledWith(5, [{ content: '<p>a</p>' }, { content: '<p>b</p>' }])
  })

  it('answers 400 for an empty list', async () => {
    expect((await post({ steps: [] })).status).toBe(400)
    expect(createRecipeSteps).not.toHaveBeenCalled()
  })

  it('answers 400 for more than 200 steps', async () => {
    const steps = Array.from({ length: 201 }, () => ({ content: '<p>x</p>' }))
    expect((await post({ steps })).status).toBe(400)
    expect(createRecipeSteps).not.toHaveBeenCalled()
  })

  it('accepts exactly 200 steps', async () => {
    const steps = Array.from({ length: 200 }, () => ({ content: '<p>x</p>' }))
    expect((await post({ steps })).status).toBe(201)
  })

  it('answers 400 when an entry has no string content', async () => {
    expect((await post({ steps: [{ content: 5 }] })).status).toBe(400)
    expect((await post({ steps: 'nope' })).status).toBe(400)
  })
})
