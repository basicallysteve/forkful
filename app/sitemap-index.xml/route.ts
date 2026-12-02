import { absoluteUrl } from '@/lib/seo'
import { generateSitemaps } from '../sitemap'

/** Re-query hourly, like the sitemaps it lists. */
export const revalidate = 3600

/**
 * Sitemap index at /sitemap.xml. Next's generateSitemaps serves /sitemap/<id>.xml but builds no
 * index, and /sitemap.xml was already submitted to search engines, so this keeps it working.
 */
export async function GET() {
  const sitemaps = await generateSitemaps()
  const entries = sitemaps.map(({ id }) => `<sitemap><loc>${absoluteUrl(`/sitemap/${id}.xml`)}</loc></sitemap>`)
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</sitemapindex>\n`
  return new Response(body, { headers: { 'Content-Type': 'application/xml' } })
}
