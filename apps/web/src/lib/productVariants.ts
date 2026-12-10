import type { Product } from '@forkful/core/types/Product'

/** Groups a search returns after collapsing duplicate names (#574). */
export const PRODUCT_GROUP_LIMIT = 20

/** Candidate rows read before collapsing (#574). */
export const PRODUCT_POOL_LIMIT = 500

// USDA records carry increasing numeric external ids, so a higher one is newer. Missing or non-numeric is lowest.
function recency(p: Product): number {
  if (p.externalId == null || !/^\d+$/.test(p.externalId)) return -1
  return Number(p.externalId)
}

function isNewer(a: Product, b: Product): boolean {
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
export function collapseProductVariants(
  pool: Product[],
  usedIds: ReadonlySet<number>,
  limit: number = PRODUCT_GROUP_LIMIT,
  hiddenNames: ReadonlySet<string> = new Set(),
): Product[] {
  const groups = new Map<string, { best: Product; count: number }>()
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
