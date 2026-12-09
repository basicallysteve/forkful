import { apiFetch } from './errors'

export type UsdaBrandedSearch<T> = { products: T[]; unavailable?: boolean }

/**
 * Searches USDA branded products. Never throws on an HTTP failure: a 503 with `unavailable: true`
 * (no USDA API key) is reported as `unavailable`, any other failure as no products.
 */
export async function apiSearchUsdaBranded<T = unknown>(query: string): Promise<UsdaBrandedSearch<T>> {
  const res = await apiFetch(`/api/usda/search?q=${encodeURIComponent(query)}&type=branded`)
  if (res.ok) return res.json()
  if (res.status === 503) {
    const body = await res.json().catch(() => null)
    if (body?.unavailable) return { products: [], unavailable: true }
  }
  return { products: [] }
}
