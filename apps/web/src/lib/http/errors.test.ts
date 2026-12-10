import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DomainError, errorResponse, readJson } from './errors'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('DomainError', () => {
  it('carries its kind and public message, and uses the public message as its own by default', () => {
    const err = new DomainError('not_found', 'Food not found')
    expect(err).toBeInstanceOf(Error)
    expect(err.kind).toBe('not_found')
    expect(err.publicMessage).toBe('Food not found')
    expect(err.message).toBe('Food not found')
  })

  it('can keep a separate internal message', () => {
    const err = new DomainError('invalid', 'Shown to the user', { message: 'internal tag' })
    expect(err.message).toBe('internal tag')
    expect(err.publicMessage).toBe('Shown to the user')
  })
})

describe('errorResponse', () => {
  it.each([
    ['invalid', 400],
    ['not_found', 404],
    ['conflict', 409],
  ] as const)('maps a %s DomainError to %i with its public message and does not report it', async (kind, status) => {
    const res = errorResponse(new DomainError(kind, 'Nope'), 'test-area')
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: 'Nope' })
    expect(captureError).not.toHaveBeenCalled()
  })

  it('answers an unknown error with a generic 500 JSON body and reports it with the area', async () => {
    const boom = new Error('connection refused: secret detail')
    const res = errorResponse(boom, 'test-area')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'test-area' }))
  })

  it('uses the route fallback wording for an unknown error when given one', async () => {
    const res = errorResponse(new Error('x'), 'food-log', { fallbackMessage: 'Could not save the log entry. Please try again.' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not save the log entry. Please try again.' })
  })

  it('treats a plain Error with a matching message as unknown, not as a domain error', () => {
    expect(errorResponse(new Error('Food not found'), 'a').status).toBe(500)
  })
})

describe('readJson', () => {
  const req = (body: string) => new Request('http://localhost/x', { method: 'POST', body })

  it('returns the parsed body', async () => {
    const result = await readJson<{ a: number }>(req('{"a":1}'))
    expect(result).toEqual({ ok: true, body: { a: 1 } })
  })

  it('returns a 400 JSON response for a malformed body', async () => {
    const result = await readJson(req('{nope'))
    if (result.ok) throw new Error('expected failure')
    expect(result.response.status).toBe(400)
    expect(await result.response.json()).toEqual({ error: 'Invalid JSON body' })
  })
})
