import { describe, it, expect, vi } from 'vitest'
import { apiSearchUsdaBranded, mapUSDABrandedToProduct, importUSDABrandedProduct } from './usda'
import type { USDABrandedItem } from '../../types/Usda'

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

const branded: USDABrandedItem = {
  fdcId: 42,
  description: 'Oat Bar',
  dataType: 'Branded',
  gtinUpc: '0123',
  servingSize: 50,
  servingSizeUnit: 'g',
  foodNutrients: [
    { nutrientId: 1008, nutrientName: 'Energy', value: 400, unitName: 'KCAL' },
    { nutrientId: 1003, nutrientName: 'Protein', value: 10, unitName: 'G' },
    { nutrientId: 1093, nutrientName: 'Sodium', value: 200, unitName: 'MG' },
  ],
}

describe('mapUSDABrandedToProduct', () => {
  it('scales per-100g nutrients to the label serving', () => {
    const p = mapUSDABrandedToProduct(branded)
    expect(p).toMatchObject({
      name: 'Oat Bar', barcode: '0123', externalId: '42', calories: 200, protein: 5, carbs: 0,
      sodium: 100, servingSize: 50, servingUnit: 'g', source: 'usda_branded', measurements: [{ unit: 'g' }],
    })
    expect(p.saturatedFat).toBeUndefined()
  })

  it('does not scale a non-gram serving', () => {
    const p = mapUSDABrandedToProduct({ ...branded, servingSize: 1, servingSizeUnit: 'ml' })
    expect(p.calories).toBe(400)
  })
})

describe('importUSDABrandedProduct', () => {
  it('adds measurements and density from the food route', async () => {
    respond(200, { measurements: [{ unit: 'bar', gramsPerUnit: 50 }], density: 1.2 })
    const p = await importUSDABrandedProduct(branded)
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toBe('/api/usda/food/42')
    expect(p.measurements).toEqual([{ unit: 'g' }, { unit: 'bar', gramsPerUnit: 50 }])
    expect(p.density).toBe(1.2)
  })

  it('falls back to the mapped product when the route fails', async () => {
    respond(500, {})
    expect((await importUSDABrandedProduct(branded)).measurements).toEqual([{ unit: 'g' }])
    global.fetch = vi.fn().mockRejectedValue(new TypeError('offline'))
    expect((await importUSDABrandedProduct(branded)).calories).toBe(200)
  })
})
