import { describe, expect, it, vi } from 'vitest'

vi.mock('../sitemap', () => ({ generateSitemaps: async () => [{ id: 0 }, { id: 1 }, { id: 2 }] }))

import { GET, revalidate } from './route'

describe('/sitemap.xml (sitemap index)', () => {
  it('is revalidated, not frozen at build time', () => {
    expect(revalidate).toBeGreaterThan(0)
  })

  it('serves XML', async () => {
    const res = await GET()
    expect(res.headers.get('content-type')).toContain('xml')
  })

  it('is a sitemapindex listing every generated sitemap by absolute URL', async () => {
    const body = await (await GET()).text()
    expect(body).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
    const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
    expect(locs.map(l => new URL(l).pathname)).toEqual(['/sitemap/0.xml', '/sitemap/1.xml', '/sitemap/2.xml'])
    expect(locs.every(l => /^https?:\/\//.test(l))).toBe(true)
  })
})
