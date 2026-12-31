import { describe, it, expect, vi } from 'vitest'

vi.mock('@/db', () => ({
  db: {
    select: () => { throw new Error('connection refused') },
    execute: () => Promise.reject(new Error('connection refused')),
  },
}))

import { getProducts } from './products'

describe('getProducts', () => {
  it('lets a database error surface instead of returning []', async () => {
    await expect(getProducts({ search: 'oats' })).rejects.toThrow('connection refused')
    await expect(getProducts()).rejects.toThrow('connection refused')
  })
})
