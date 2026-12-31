import type { Product } from '@forkful/core/types/Product'

/** Groups a search returns after collapsing duplicate names (#574). */
export const PRODUCT_GROUP_LIMIT = 20

/**
 * Matching products the search keeps before collapsing (#574, #822). The match runs through the trigram
 * index and stops at this many hits; only id, name and external id are read for them, so the pool can be
 * wider than the 500 full rows it used to be.
 */
export const PRODUCT_POOL_CAP = 1000

/** What collapsing needs to know about a candidate; a full Product satisfies it. */
export type ProductCandidate = Pick<Product, 'id' | 'name' | 'externalId'>

// USDA records carry increasing numeric external ids, so a higher one is newer. Missing or non-numeric is lowest.
function recency(p: ProductCandidate): number {
  if (p.externalId == null || !/^\d+$/.test(p.externalId)) return -1
  return Number(p.externalId)
}

function isNewer(a: ProductCandidate, b: ProductCandidate): boolean {
  const ra = recency(a)
  const rb = recency(b)
  return ra !== rb ? ra > rb : a.id > b.id
}

/**
 * Collapses a name-ordered candidate pool to one row per lower-cased name (the first `limit` groups, in pool
 * order). A group is represented by a variant the user has used (`usedIds`: in their pantry or log) when there
 * is one, else the newest record; among several used variants, the newest of them. `variantCount` is the
 * number of rows in the group within the pool. Groups whose lower-cased name is in `hiddenNames`
 * (already shown elsewhere in the dialog) are dropped before the cap, so the result refills from the pool.
 */
export function collapseProductVariants<T extends ProductCandidate>(
  pool: T[],
  usedIds: ReadonlySet<number>,
  limit: number = PRODUCT_GROUP_LIMIT,
  hiddenNames: ReadonlySet<string> = new Set(),
): Array<T & { variantCount: number }> {
  const groups = new Map<string, { best: T; count: number }>()
  for (const p of pool) {
    const key = p.name.toLowerCase()
    if (hiddenNames.has(key)) continue
    const g = groups.get(key)
    if (!g) {
      groups.set(key, { best: p, count: 1 })
      continue
    }
    g.count += 1
    const bestUsed = usedIds.has(g.best.id)
    const pUsed = usedIds.has(p.id)
    if (pUsed !== bestUsed ? pUsed : isNewer(p, g.best)) g.best = p
  }
  return [...groups.values()].slice(0, limit).map(({ best, count }) => ({ ...best, variantCount: count }))
}
