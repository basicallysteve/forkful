import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('recipe-scrapers', () => ({ scrapeRecipe: vi.fn() }))
vi.mock('@/lib/auth', () => ({ isAdmin: vi.fn() }))

// Every query chain rejects, like a database outage.
const boom = vi.hoisted(() => new Error('connection refused'))
vi.mock('@/db', () => {
  const chain: unknown = new Proxy(() => chain, {
    get: (_t, prop) => (prop === 'then' ? (_res: unknown, rej: (e: unknown) => void) => rej(boom) : chain),
    apply: () => chain,
  })
  return { db: { select: () => chain, selectDistinct: () => chain, execute: () => Promise.reject(boom) } }
})

import { getPantryItems, getPantryItemById } from './pantry'
import { getFoods, getFoodsByNames } from './foods'
import { getRecipes, getTopRecipes, getForYouRecipes } from './recipes'

// #824: a failed read must reach the route (500 plus a Sentry event), not read as "nothing here".
describe('reads reject when the database fails instead of returning [] or null (#824)', () => {
  it.each([
    ['getPantryItems', () => getPantryItems(1)],
    ['getPantryItemById', () => getPantryItemById(1, 1)],
    ['getFoods', () => getFoods()],
    ['getFoodsByNames', () => getFoodsByNames(['oats'])],
    ['getRecipes', () => getRecipes()],
    ['getTopRecipes', () => getTopRecipes(3)],
    ['getForYouRecipes', () => getForYouRecipes(['Italian'])],
  ])('%s', async (_name, call) => {
    await expect(call()).rejects.toBe(boom)
  })
})
