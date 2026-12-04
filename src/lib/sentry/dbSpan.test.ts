import { describe, it, expect, vi, beforeEach } from 'vitest'

const { startSpan } = vi.hoisted(() => ({ startSpan: vi.fn() }))
vi.mock('@sentry/nextjs', () => ({ startSpan }))

import { dbSpan } from '@/lib/sentry/dbSpan'

describe('dbSpan', () => {
  beforeEach(() => {
    startSpan.mockReset()
    startSpan.mockImplementation((_opts: unknown, cb: () => unknown) => cb())
  })

  it('runs the read inside a db.query span with a fixed name and returns its result', async () => {
    const rows = [{ id: 1 }]
    const result = await dbSpan('log.search.products', () => Promise.resolve(rows))
    expect(result).toBe(rows)
    expect(startSpan).toHaveBeenCalledTimes(1)
    expect(startSpan.mock.calls[0][0]).toEqual({ op: 'db.query', name: 'log.search.products' })
  })

  it('propagates a rejected read', async () => {
    await expect(dbSpan('x', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
  })
})
