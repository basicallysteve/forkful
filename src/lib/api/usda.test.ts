import { describe, it, expect, vi } from 'vitest'
import { apiSearchUsdaBranded } from './usda'

function respond(status: number, body: unknown) {
  global.fetch = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body } as Response)
}

describe('apiSearchUsdaBranded', () => {
  it('requests the encoded branded search and returns the products', async () => {
    respond(200, { products: [{ fdcId: 1 }] })
    expect(await apiSearchUsdaBranded('a&b c')).toEqual({ products: [{ fdcId: 1 }] })
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toBe('/api/usda/search?q=a%26b%20c&type=branded')
  })

  it('reports unavailable on a 503 with unavailable: true', async () => {
    respond(503, { unavailable: true })
    expect(await apiSearchUsdaBranded('x')).toEqual({ products: [], unavailable: true })
  })

  it('returns no products on any other failure', async () => {
    respond(500, { error: 'boom' })
    expect(await apiSearchUsdaBranded('x')).toEqual({ products: [] })
    respond(503, null)
    expect(await apiSearchUsdaBranded('x')).toEqual({ products: [] })
  })
})
