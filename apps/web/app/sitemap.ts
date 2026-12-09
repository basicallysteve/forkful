import type { MetadataRoute } from 'next'
import { getAllPosts } from '@/lib/mdx'
import { countPublicRecipes, getPublicRecipeSitemapRows } from '@/lib/recipes'
import { absoluteUrl } from '@/lib/seo'
import { toRecipeUrl } from '@forkful/core/utils/slug'

/** Re-query hourly rather than freezing the list at build time. */
export const revalidate = 3600

/** Google's limit is 50,000 URLs per sitemap. */
export const SITEMAP_PAGE_SIZE = 50000

/** Crawl hints. Google ignores changefreq, but other crawlers may use it. */
export const RECIPE_CHANGE_FREQUENCY = 'weekly' as const
export const MARKETING_CHANGE_FREQUENCY = 'monthly' as const

/** Marketing pages only. Signed-in app screens are deliberately not listed. */
const MARKETING_PATHS = ['/', '/about', '/blog', '/privacy', '/terms']

/**
 * Sitemap 0 is the marketing pages and blog posts. Sitemaps 1..N hold public, published Recipes,
 * SITEMAP_PAGE_SIZE per sitemap (ADR-0032, Crawler Exemption). They are served at /sitemap/<id>.xml
 * and listed in robots.txt.
 */
export async function generateSitemaps() {
  const pages = Math.ceil((await countPublicRecipes()) / SITEMAP_PAGE_SIZE)
  return Array.from({ length: pages + 1 }, (_, id) => ({ id }))
}

export default async function sitemap(props: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  const id = Number(await props.id)

  if (id === 0) {
    const posts = getAllPosts().map(post => ({
      url: absoluteUrl(`/blog/${post.slug}`),
      changeFrequency: MARKETING_CHANGE_FREQUENCY,
      ...(post.date ? { lastModified: new Date(post.date) } : {}),
    }))
    return [...MARKETING_PATHS.map(path => ({ url: absoluteUrl(path), changeFrequency: MARKETING_CHANGE_FREQUENCY })), ...posts]
  }

  const rows = await getPublicRecipeSitemapRows((id - 1) * SITEMAP_PAGE_SIZE, SITEMAP_PAGE_SIZE)
  return rows.map(row => ({
    url: absoluteUrl(toRecipeUrl(row.shortId, row.name)),
    changeFrequency: RECIPE_CHANGE_FREQUENCY,
    // Recipes have no date_updated column yet, so the publish date is the best signal we have.
    ...(row.datePublished ? { lastModified: row.datePublished } : {}),
  }))
}
