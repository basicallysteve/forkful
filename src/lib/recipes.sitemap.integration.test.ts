import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { like } from 'drizzle-orm'
import { db } from '@/db'
import { recipes } from '@/db/schema'
import { countPublicRecipes, getPublicRecipeSitemapRows } from './recipes'

const stamp = Date.now().toString(36)
const mk = (suffix: string, over: Partial<typeof recipes.$inferInsert>) => ({
  name: `ITest Sitemap ${suffix}`,
  shortId: `${stamp}${suffix}`.slice(-8),
  ...over,
})

beforeAll(async () => {
  const published = new Date('2026-01-01')
  await db.insert(recipes).values([
    mk('pub', { isPublic: 1, datePublished: published }),
    mk('prv', { isPublic: 0, datePublished: published }),
    mk('unp', { isPublic: 1, datePublished: null }),
    mk('del', { isPublic: 1, datePublished: published, dateDeleted: new Date() }),
  ])
})

afterAll(async () => {
  await db.delete(recipes).where(like(recipes.name, 'ITest Sitemap%'))
})

describe('public recipe sitemap queries', () => {
  it('lists public, published, non-deleted recipes only', async () => {
    const rows = await getPublicRecipeSitemapRows(0, 100000)
    const names = rows.filter(r => r.name.startsWith('ITest Sitemap')).map(r => r.name)
    expect(names).toEqual(['ITest Sitemap pub'])
  })

  it('returns date_published for lastModified', async () => {
    const rows = await getPublicRecipeSitemapRows(0, 100000)
    const row = rows.find(r => r.name === 'ITest Sitemap pub')
    expect(row?.datePublished).toEqual(new Date('2026-01-01'))
  })

  it('pages with offset and limit, and counts the same set', async () => {
    const total = await countPublicRecipes()
    expect((await getPublicRecipeSitemapRows(0, 1)).length).toBe(Math.min(1, total))
    expect((await getPublicRecipeSitemapRows(total, 10)).length).toBe(0)
  })
})
