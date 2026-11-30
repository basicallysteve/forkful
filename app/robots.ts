import type { MetadataRoute } from 'next'
import { absoluteUrl } from '@/lib/seo'
import { generateSitemaps } from './sitemap'

/**
 * Public and marketing pages, and public Recipe pages (/recipes, /recipes/<id>/<slug>), stay crawlable
 * (ADR-0032, Crawler Exemption). Only the API, admin and signed-in or auth screens are blocked.
 */
/** The sitemap list comes from the database, so re-query rather than freeze it at build. */
export const revalidate = 3600

export default async function robots(): Promise<MetadataRoute.Robots> {
  const sitemaps = await generateSitemaps()
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/admin',
        '/pantry',
        '/profile',
        '/shopping-list',
        '/log',
        '/foods',
        '/recipes/new',
        '/welcome',
        '/waitlist',
        '/login',
        '/logout',
        '/create-account',
        '/forgot-password',
        '/reset-password',
      ],
    },
    sitemap: sitemaps.map(({ id }) => absoluteUrl(`/sitemap/${id}.xml`)),
  }
}
