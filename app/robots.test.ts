import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./sitemap', () => ({ generateSitemaps: async () => [{ id: 0 }, { id: 1 }, { id: 2 }] }))

import robots, { revalidate } from './robots'

describe('robots', () => {
  let result: Awaited<ReturnType<typeof robots>>
  beforeAll(async () => {
    result = await robots()
  })
  const rule = () => (Array.isArray(result.rules) ? result.rules[0] : result.rules)
  const disallow = () => ([] as string[]).concat(rule().disallow ?? [])
  const allow = () => ([] as string[]).concat(rule().allow ?? [])

  it('is revalidated, since its sitemap list comes from the database', () => {
    expect(revalidate).toBeGreaterThan(0)
  })

  it('applies to all crawlers and allows the site root', () => {
    expect(rule().userAgent).toBe('*')
    expect(allow()).toContain('/')
  })

  it('blocks the api, admin and signed-in app screens', () => {
    for (const path of ['/api/', '/admin', '/pantry', '/profile', '/shopping-list', '/recipes/new']) {
      expect(disallow()).toContain(path)
    }
  })

  it('does not block public pages or recipe detail pages (Crawler Exemption, ADR-0032)', () => {
    for (const path of ['/', '/blog', '/blog/hello', '/about', '/recipes', '/recipes/abc123/some-recipe']) {
      expect(disallow().some(d => path.startsWith(d))).toBe(false)
    }
  })

  it('points at every generated sitemap by absolute URL', () => {
    const maps = ([] as string[]).concat(result.sitemap ?? [])
    expect(maps.every(m => /^https?:\/\//.test(m))).toBe(true)
    expect(maps.map(m => new URL(m).pathname)).toEqual(['/sitemap/0.xml', '/sitemap/1.xml', '/sitemap/2.xml'])
  })
})
