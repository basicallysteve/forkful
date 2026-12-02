import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/mdx', () => ({
  getAllPosts: () => [
    { slug: 'newer', title: 'Newer', description: '', date: '2026-07-01' },
    { slug: 'older', title: 'Older', description: '', date: '2026-06-10' },
  ],
}))

const countPublicRecipes = vi.fn()
const getPublicRecipeSitemapRows = vi.fn()
vi.mock('@/lib/recipes', () => ({
  countPublicRecipes: () => countPublicRecipes(),
  getPublicRecipeSitemapRows: (offset: number, limit: number) => getPublicRecipeSitemapRows(offset, limit),
}))

import sitemap, { generateSitemaps, SITEMAP_PAGE_SIZE } from './sitemap'

const idOf = (id: number) => ({ id: Promise.resolve(String(id)) })

beforeEach(() => {
  countPublicRecipes.mockReset().mockResolvedValue(0)
  getPublicRecipeSitemapRows.mockReset().mockResolvedValue([])
})

describe('sitemap: marketing and blog (sitemap 0)', () => {
  it('lists the marketing pages and the blog index', async () => {
    const urls = (await sitemap(idOf(0))).map(e => new URL(e.url).pathname)
    for (const path of ['/', '/about', '/privacy', '/terms', '/blog']) expect(urls).toContain(path)
  })

  it('lists every blog post with lastModified from the post date', async () => {
    const entries = await sitemap(idOf(0))
    expect(entries.find(e => e.url.endsWith('/blog/newer'))?.lastModified).toEqual(new Date('2026-07-01'))
    expect(entries.map(e => e.url).some(u => u.endsWith('/blog/older'))).toBe(true)
  })

  it('marks every marketing page and blog post changeFrequency monthly', async () => {
    const entries = await sitemap(idOf(0))
    expect(entries.length).toBeGreaterThan(0)
    for (const e of entries) expect(e.changeFrequency).toBe('monthly')
  })

  it('does not list signed-in app screens, auth, admin or api', async () => {
    const banned = ['/api', '/admin', '/profile', '/pantry', '/shopping-list', '/log', '/login', '/create-account', '/welcome', '/foods', '/recipes']
    for (const e of await sitemap(idOf(0))) {
      const path = new URL(e.url).pathname
      expect(banned.some(b => path === b || path.startsWith(`${b}/`))).toBe(false)
    }
  })
})

describe('sitemap: recipes (sitemaps 1..N)', () => {
  it('lists each recipe at /recipes/<shortId>/<slug> as an absolute URL', async () => {
    getPublicRecipeSitemapRows.mockResolvedValue([
      { shortId: 'abc12345', name: 'Lemon Tart!', datePublished: new Date('2026-05-01') },
    ])
    const entries = await sitemap(idOf(1))
    expect(entries).toHaveLength(1)
    expect(entries[0].url).toMatch(/^https?:\/\//)
    expect(new URL(entries[0].url).pathname).toBe('/recipes/abc12345/lemon-tart')
  })

  it('sets lastModified from date_published (recipes have no date_updated column yet)', async () => {
    getPublicRecipeSitemapRows.mockResolvedValue([
      { shortId: 'bbbbbbbb', name: 'Soup', datePublished: new Date('2026-05-02') },
    ])
    const [entry] = await sitemap(idOf(1))
    expect(entry.lastModified).toEqual(new Date('2026-05-02'))
  })

  it('marks every recipe changeFrequency weekly', async () => {
    getPublicRecipeSitemapRows.mockResolvedValue([
      { shortId: 'aaaaaaaa', name: 'Soup', datePublished: null },
      { shortId: 'bbbbbbbb', name: 'Stew', datePublished: new Date('2026-05-02') },
    ])
    const entries = await sitemap(idOf(1))
    expect(entries).toHaveLength(2)
    for (const e of entries) expect(e.changeFrequency).toBe('weekly')
  })

  it('reads page n at offset (n-1) * page size, one page of rows at a time', async () => {
    await sitemap(idOf(3))
    expect(getPublicRecipeSitemapRows).toHaveBeenCalledWith(2 * SITEMAP_PAGE_SIZE, SITEMAP_PAGE_SIZE)
  })
})

describe('generateSitemaps', () => {
  it('stays under the 50,000-URL limit per sitemap', () => {
    expect(SITEMAP_PAGE_SIZE).toBeLessThanOrEqual(50000)
  })

  it('is just the marketing sitemap when there are no recipes', async () => {
    expect(await generateSitemaps()).toEqual([{ id: 0 }])
  })

  it('adds one recipe sitemap while the count fits in a page', async () => {
    countPublicRecipes.mockResolvedValue(SITEMAP_PAGE_SIZE)
    expect(await generateSitemaps()).toEqual([{ id: 0 }, { id: 1 }])
  })

  it('splits into another recipe sitemap once a page is full', async () => {
    countPublicRecipes.mockResolvedValue(SITEMAP_PAGE_SIZE + 1)
    expect(await generateSitemaps()).toEqual([{ id: 0 }, { id: 1 }, { id: 2 }])
  })
})
