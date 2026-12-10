import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ApiError, type ApiErrorKind } from './errors'
import * as foods from './foods'
import * as foodLog from './foodLog'
import * as waitlist from './waitlist'
import * as waitlistAdmin from './waitlistAdmin'
import * as users from './users'

const failing = (status: number, body?: unknown) =>
  ({
    ok: false,
    status,
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body')
      return body
    },
  }) as unknown as Response

type Call = [name: string, run: () => Promise<unknown>]

const food = { id: 1, name: 'Oats' } as Parameters<typeof foods.apiUpdateFood>[0]

// The wrappers still on generic errors or assertWriteOk before #434. Same shape as clientErrors.test.ts.
const calls: Call[] = [
  ['apiFetchFoods', () => foods.apiFetchFoods()],
  ['apiFetchFood', () => foods.apiFetchFood('oats')],
  ['apiCreateFood', () => foods.apiCreateFood(food)],
  ['apiUpdateFood', () => foods.apiUpdateFood(food)],
  ['apiFetchLoggedDays', () => foodLog.apiFetchLoggedDays('2026-12-01', '2026-12-31')],
  ['apiCreateFoodLogEntry', () => foodLog.apiCreateFoodLogEntry({ amount: 1, unit: 'g', logDate: '2026-12-10', mealSlot: 'Lunch' })],
  ['apiDeleteFoodLogEntry', () => foodLog.apiDeleteFoodLogEntry(1)],
  ['apiRestoreFoodLogEntry', () => foodLog.apiRestoreFoodLogEntry(1)],
  ['apiSearchLoggables', () => foodLog.apiSearchLoggables('oat')],
  ['apiJoinWaitlist', () => waitlist.apiJoinWaitlist({ email: 'a@example.com', name: 'A', marketingEmailOptIn: false })],
  ['apiListWaitlist', () => waitlistAdmin.apiListWaitlist()],
  ['apiInvite', () => waitlistAdmin.apiInvite({ entryId: 1 })],
  ['apiSendWaitlistNotice', () => waitlistAdmin.apiSendWaitlistNotice()],
  ['apiRevokeInvite', () => waitlistAdmin.apiRevokeInvite(1)],
  ['apiDeleteWaitlistEntry', () => waitlistAdmin.apiDeleteWaitlistEntry(1)],
]

// These return null on a 404 instead of throwing.
const nullOn404 = new Set(['apiFetchFood'])

const statuses: [number, ApiErrorKind][] = [
  [401, 'unauthorized'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [422, 'invalid'],
  [500, 'server'],
]

beforeEach(() => {
  vi.restoreAllMocks()
})

describe.each(calls)('%s', (name, run) => {
  it.each(statuses.filter(([s]) => s !== 404 || !nullOn404.has(name)))(
    'throws an ApiError of the right kind for %i (%s)',
    async (status, kind) => {
      global.fetch = vi.fn().mockResolvedValue(failing(status))
      const err = await run().then(() => null, (e: unknown) => e)
      expect(err).toBeInstanceOf(ApiError)
      expect((err as ApiError).status).toBe(status)
      expect((err as ApiError).kind).toBe(kind)
    },
  )

  it('keeps the server error message', async () => {
    global.fetch = vi.fn().mockResolvedValue(failing(400, { error: 'Server said no' }))
    const err = await run().then(() => null, (e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).message).toBe('Server said no')
  })

  it('reports a dropped connection as a network ApiError', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const err = await run().then(() => null, (e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).kind).toBe('network')
  })
})

describe('null on 404', () => {
  it('apiFetchFood still resolves null', async () => {
    global.fetch = vi.fn().mockResolvedValue(failing(404))
    await expect(foods.apiFetchFood('nope')).resolves.toBeNull()
  })
})

describe('success paths with 204', () => {
  it.each([
    ['apiDeleteFood', () => foods.apiDeleteFood('oats')],
    ['apiDeleteFoodLogEntry', () => foodLog.apiDeleteFoodLogEntry(1)],
    ['apiRevokeInvite', () => waitlistAdmin.apiRevokeInvite(1)],
    ['apiDeleteWaitlistEntry', () => waitlistAdmin.apiDeleteWaitlistEntry(1)],
  ] as Call[])('%s resolves on a 204', async (_name, run) => {
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    await expect(run()).resolves.toBeUndefined()
  })

  it('apiInvite still resolves already-invited on a 409', async () => {
    global.fetch = vi.fn().mockResolvedValue(failing(409, { error: 'dup' }))
    await expect(waitlistAdmin.apiInvite({ entryId: 1 })).resolves.toEqual({ status: 'already-invited' })
  })
})

describe('apiLogout', () => {
  it('reports a dropped connection as a network ApiError', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const err = await users.apiLogout().then(() => null, (e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).kind).toBe('network')
  })
})
