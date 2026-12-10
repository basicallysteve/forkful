import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { PATCH } from './route'
import { getSessionUser } from '@/lib/auth'
import { updateFoodLogEntry } from '@/lib/foodLog'
import { captureError } from '@/lib/logger'
import { DomainError } from '@/lib/http/errors'
import { taskRunner } from '@/lib/TaskRunner'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/foodLog', () => ({ updateFoodLogEntry: vi.fn(), deleteFoodLogEntry: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: vi.fn((fn: () => unknown) => fn()) } }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn(), logInfo: vi.fn() }))

// The server's cap on one amount (the amount column is numeric(10,2); macros scale from it).
const MAX_LOG_AMOUNT = 1_000_000

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const patch = (body: unknown, id = '5') =>
  PATCH(new Request('http://localhost/api/log/5', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }), params(id))

describe('PATCH /api/log/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (updateFoodLogEntry as Mock).mockResolvedValue({ id: 5, amount: 300, calories: 300, clearedPantryItems: [], levelChanges: [] })
  })

  it('returns 401 when signed out and updates nothing', async () => {
    (getSessionUser as Mock).mockResolvedValue(null)
    expect((await patch({ mealSlot: 'Lunch' })).status).toBe(401)
    expect(updateFoodLogEntry).not.toHaveBeenCalled()
  })

  it.each(['abc', '0', '-3', '1.5'])('returns 400 for id %s', async (id) => {
    expect((await patch({ mealSlot: 'Lunch' }, id)).status).toBe(400)
    expect(updateFoodLogEntry).not.toHaveBeenCalled()
  })

  it('returns 400 for a body that is not JSON', async () => {
    expect((await patch('{nope')).status).toBe(400)
  })

  it.each([
    ['nothing to change', {}],
    ['a zero amount', { amount: 0 }],
    ['a negative amount', { amount: -1 }],
    ['a string amount', { amount: '3' }],
    ['a huge amount (99999999999)', { amount: 99999999999 }],
    ['an amount above the maximum', { amount: MAX_LOG_AMOUNT + 1 }],
    ['a blank unit', { unit: '  ' }],
    ['a bad log date', { logDate: '12/09/2026' }],
    ['a blank meal slot', { mealSlot: ' ' }],
    ['a meal slot over 50 characters', { mealSlot: 'x'.repeat(51) }],
    ['a non-boolean updatePantry', { amount: 2, updatePantry: 'yes' }],
  ])('returns 400 for %s', async (_name, body) => {
    const res = await patch(body)
    expect(res.status).toBe(400)
    expect(typeof (await res.json()).error).toBe('string')
    expect(updateFoodLogEntry).not.toHaveBeenCalled()
  })

  it('updates through the task runner with the signed-in user and trimmed fields, and returns the entry', async () => {
    const res = await patch({ amount: 300, unit: ' g ', mealSlot: ' Lunch ', logDate: '2026-12-09', updatePantry: true })
    expect(res.status).toBe(200)
    expect(updateFoodLogEntry).toHaveBeenCalledWith({ id: 5, userId: 7, amount: 300, unit: 'g', mealSlot: 'Lunch', logDate: '2026-12-09', updatePantry: true })
    expect(taskRunner.run).toHaveBeenCalled()
    const body = await res.json()
    expect(body.id).toBe(5)
    expect(body.clearedPantryItems).toEqual([])
  })

  it('accepts an amount at the maximum', async () => {
    expect((await patch({ amount: MAX_LOG_AMOUNT })).status).toBe(200)
  })

  it('accepts a change to the slot alone', async () => {
    const res = await patch({ mealSlot: 'Lunch' })
    expect(res.status).toBe(200)
    expect(updateFoodLogEntry).toHaveBeenCalledWith({ id: 5, userId: 7, mealSlot: 'Lunch' })
  })

  it.each([
    ['not_found', 404, 'Log entry not found'],
    ['invalid', 400, 'Invalid unit'],
  ] as const)('maps a %s DomainError to %i with its public message', async (kind, status, message) => {
    (updateFoodLogEntry as Mock).mockRejectedValue(new DomainError(kind, message))
    const res = await patch({ amount: 2 })
    expect(res.status).toBe(status)
    expect((await res.json()).error).toBe(message)
  })

  it('reports an unexpected error and answers 500 without the raw message', async () => {
    (updateFoodLogEntry as Mock).mockRejectedValue(new Error('connection refused at 10.0.0.1'))
    const res = await patch({ amount: 2 })
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('10.0.0.1')
    expect(captureError).toHaveBeenCalled()
  })
})
