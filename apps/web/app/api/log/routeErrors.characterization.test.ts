import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { POST } from './route'
import { getSessionUser } from '@/lib/auth'
import { createFoodLogEntry } from '@/lib/foodLog'
import { captureError } from '@/lib/logger'
import { DomainError, type DomainErrorKind } from '@/lib/http/errors'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/foodLog', () => ({ createFoodLogEntry: vi.fn(), createPreparedMealLogEntry: vi.fn(), getDailyLog: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: vi.fn((fn: () => unknown) => fn()) } }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn(), logInfo: vi.fn() }))

function post() {
  return POST(new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ foodId: 1, amount: 2, unit: 'g', logDate: '2026-11-16', mealSlot: 'Breakfast' }),
  }))
}

// Pins today's status codes and bodies so the error-seam refactor (#497) cannot change them.
describe('POST /api/log error responses (characterization)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 })
  })

  it.each([
    ['Food not found', 404, 'Food not found'],
    ['Recipe not found', 404, 'Recipe not found'],
    ['Product not found', 404, 'Product not found'],
    ['Pantry item not found', 404, 'Pantry item not found'],
    ['Pantry item does not match', 400, 'That pantry item is not the food or product being logged'],
    ['Unit not convertible to pantry item', 400, "That unit cannot be converted to the pantry item's unit"],
    ['Prepared meal has no servings made', 400, 'This prepared meal has no servings made. Edit it in your pantry before logging it.'],
    ['Estimate not allowed', 400, 'Its nutrition is already computed, so it cannot be estimated'],
    ['Invalid unit', 400, 'Invalid unit'],
  ])('maps the library error "%s" to %i with its approved wording', async (message, status, error) => {
    const kind: DomainErrorKind = status === 404 ? 'not_found' : 'invalid';
    (createFoodLogEntry as Mock).mockRejectedValue(new DomainError(kind, error, { message }))
    const res = await post()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
    expect(captureError).not.toHaveBeenCalled()
  })

  it('maps a stale-session user_id foreign key violation to 401', async () => {
    (createFoodLogEntry as Mock).mockRejectedValue(Object.assign(new Error('fk'), { cause: { code: '23503', constraint_name: 'food_log_entries_user_id_fkey' } }))
    const res = await post()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Your session is out of date. Please sign out and sign back in.' })
  })

  it('answers an unknown error with a 500 JSON body and reports it', async () => {
    const boom = new Error('connection refused');
    (createFoodLogEntry as Mock).mockRejectedValue(boom)
    const res = await post()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not save the log entry. Please try again.' })
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'food-log' }))
  })
})

describe('POST /api/log malformed body (error seam, #497)', () => {
  it('answers malformed JSON with a 400', async () => {
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 })
    const res = await POST(new Request('http://localhost/api/log', { method: 'POST', body: '{nope' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' })
  })
})
