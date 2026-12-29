import { describe, it, expect, vi } from 'vitest'
import { optionalSection } from './optionalSection'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

describe('optionalSection', () => {
  it('passes a resolved value through', async () => {
    expect(await optionalSection(Promise.resolve([1]), [], 'home')).toEqual([1])
    expect(captureError).not.toHaveBeenCalled()
  })

  it('reports a rejection with the area and resolves to the fallback', async () => {
    const boom = new Error('down')
    expect(await optionalSection(Promise.reject(boom), [], 'home')).toEqual([])
    expect(captureError).toHaveBeenCalledWith(boom, { area: 'home' })
  })
})
