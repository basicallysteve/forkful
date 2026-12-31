import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getTableConfig } from 'drizzle-orm/pg-core'

const spanNames: string[] = []
vi.mock('@/lib/sentry/dbSpan', () => ({
  dbSpan: (name: string, fn: () => unknown) => { spanNames.push(name); return fn() },
}))
vi.mock('@/db', () => ({
  db: { select: () => ({ from: () => ({ where: async () => [] }) }) },
}))

import { getProductByBarcode } from './products'
import { products } from '@/db/schema'

beforeEach(() => { spanNames.length = 0 })

describe('getProductByBarcode (#821)', () => {
  it('runs inside the products.barcode db span and returns null for no match', async () => {
    expect(await getProductByBarcode('0123456789012')).toBeNull()
    expect(spanNames).toEqual(['products.barcode'])
  })
})

describe('products barcode index (#821)', () => {
  it('declares a partial products_barcode_idx on barcode', () => {
    const idx = getTableConfig(products).indexes.find(i => i.config.name === 'products_barcode_idx')
    expect(idx).toBeDefined()
    expect(idx!.config.columns.map(c => (c as { name: string }).name)).toEqual(['barcode'])
    expect(idx!.config.where).toBeDefined()
  })
})
