import type { OFFProduct } from '@forkful/core/types/OpenFoodFacts'

const OFF_BASE = 'https://world.openfoodfacts.org'
const USER_AGENT = 'EatForkful/1.0 (https://eatforkful.com)'

interface OFFSearchResponse {
  products: OFFProduct[]
  count: number
}

interface OFFProductResponse {
  product: OFFProduct
  status: number
}

export async function searchOpenFoodFacts(query: string): Promise<OFFProduct[]> {
  const params = new URLSearchParams({
    search_terms: query,
    json: '1',
    page_size: '10',
    fields: 'code,product_name,nutriments,serving_size,serving_quantity,brands',
  })

  const res = await fetch(`${OFF_BASE}/cgi/search.pl?${params}`, {
    headers: { 'User-Agent': USER_AGENT },
    next: { revalidate: 60 },
  })

  if (!res.ok) throw new Error(`OpenFoodFacts search failed: ${res.status}`)

  const data: OFFSearchResponse = await res.json()
  return (data.products ?? []).filter((p) => p.product_name)
}

export async function getOpenFoodFactsProduct(barcode: string): Promise<OFFProduct | null> {
  const res = await fetch(
    `${OFF_BASE}/api/v2/product/${barcode}.json?fields=code,product_name,nutriments,serving_size,serving_quantity,brands`,
    { headers: { 'User-Agent': USER_AGENT } }
  )

  if (!res.ok) return null

  const data: OFFProductResponse = await res.json()
  if (data.status !== 1 || !data.product?.product_name) return null
  return data.product
}
