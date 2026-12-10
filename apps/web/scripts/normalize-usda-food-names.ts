#!/usr/bin/env bun
/**
 * One-time migration: normalize USDA food names in the `foods` table.
 *
 * Queries all rows with source = 'usda', calls Claude to produce a
 * human-readable name for each, and updates name + slug in place.
 *
 * Usage:
 *   bun run normalize:usda-names
 *   bun --conditions=react-server --env-file .env.production scripts/normalize-usda-food-names.ts
 *
 * Options:
 *   --dry-run   Print proposed changes without writing to the DB
 *   --batch N   Number of concurrent Claude calls (default: 5)
 *
 * Re-runnable: foods whose name contains a comma outside of parentheses are
 * considered un-normalized and will be processed; all others are skipped.
 * LLM failures fall back to the raw description; those rows are logged at the end.
 */

import { parseArgs } from 'node:util'
import { isNull, eq } from 'drizzle-orm'
import { db } from '@/db'
import { foods } from '@/db/schema'
import { normalizeUSDAFoodName, isUSDANameRaw, AIBudgetExhaustedError } from '@/lib/usda'
import { toSlug } from '@forkful/core/utils/slug'

const { values: args } = parseArgs({
  args: process.argv.slice(2),
  options: {
    'dry-run': { type: 'boolean', default: false },
    batch: { type: 'string', default: '5' },
  },
})

const DRY_RUN = args['dry-run']
const CONCURRENCY = Math.max(1, parseInt(args.batch ?? '5', 10))


function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

function progress(done: number, total: number) {
  const pct = Math.round((done / total) * 100)
  process.stdout.write(`\r  ${done.toLocaleString()} / ${total.toLocaleString()} (${pct}%)  `)
}

// Sliding-window rate limiter. Serialises the acquire() check so concurrent
// callers don't all see the same window state before any of them have recorded.
class RateLimiter {
  private timestamps: number[] = []
  private chain = Promise.resolve()

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  throttle<T>(fn: () => Promise<T>): Promise<T> {
    const slot = this.chain.then(async () => {
      while (true) {
        const now = Date.now()
        this.timestamps = this.timestamps.filter(t => now - t < this.windowMs)
        if (this.timestamps.length < this.limit) {
          this.timestamps.push(now)
          return
        }
        const waitMs = this.windowMs - (now - this.timestamps[0]) + 50
        await new Promise(r => setTimeout(r, waitMs))
      }
    })
    this.chain = slot.then(() => {}, () => {})
    return slot.then(() => fn())
  }
}

// ── Fetch all non-deleted USDA foods ─────────────────────────────────────────

console.log('\nFetching USDA foods from database…')

const allFoods = await db
  .select({ id: foods.id, name: foods.name, slug: foods.slug, source: foods.source })
  .from(foods)
  .where(isNull(foods.dateDeleted))

const allSlugs = new Set(allFoods.map(r => r.slug).filter(Boolean) as string[])
const candidates = allFoods.filter(r => r.source === 'usda')
const toProcess = candidates.filter(r => isUSDANameRaw(r.name))
const alreadyNormalized = candidates.length - toProcess.length

console.log(`  ${candidates.length.toLocaleString()} USDA foods total`)
console.log(`  ${alreadyNormalized.toLocaleString()} already normalized (skipped)`)
console.log(`  ${toProcess.length.toLocaleString()} need normalization`)

if (toProcess.length === 0) {
  console.log('\nNothing to do.\n')
  process.exit(0)
}

if (DRY_RUN) {
  console.log('\n[dry-run] Sampling first 5 names that would be normalized:')
  for (const row of toProcess.slice(0, 5)) {
    console.log(`  "${row.name}"`)
  }
  console.log('\n[dry-run] No changes written.\n')
  process.exit(0)
}

// ── Normalize and write inline ────────────────────────────────────────────────

const RATE_LIMIT = 45 // stay safely under the 50 RPM API limit
const limiter = new RateLimiter(RATE_LIMIT, 60_000)

console.log(`\nNormalizing with concurrency=${CONCURRENCY}, rate limit=${RATE_LIMIT}/min…`)

let successes = 0
const failedNames: { id: number; name: string }[] = []
let done = 0

let creditExhausted = false
for (const batch of chunk(toProcess, CONCURRENCY)) {
  if (creditExhausted) break
  await Promise.all(
    batch.map(async row => {
      if (creditExhausted) return
      let newName: string
      try {
        newName = await limiter.throttle(() => normalizeUSDAFoodName(row.name))
      } catch (err) {
        if (err instanceof AIBudgetExhaustedError) {
          creditExhausted = true
          console.error('\n[usda-normalize] Anthropic credits exhausted — stopping early.')
          return
        }
        throw err
      }

      // If the LLM returned the unchanged raw string, treat it as a failure.
      if (newName === row.name) {
        failedNames.push({ id: row.id, name: row.name })
        done++
        progress(done, toProcess.length)
        return
      }

      let baseSlug = toSlug(newName)
      if (allSlugs.has(baseSlug) && baseSlug !== row.slug) baseSlug = `${baseSlug}-${row.id}`
      allSlugs.add(baseSlug)

      await db
        .update(foods)
        .set({ name: newName, slug: baseSlug, dateUpdated: new Date() })
        .where(eq(foods.id, row.id))

      successes++
      done++
      progress(done, toProcess.length)
    })
  )
}
process.stdout.write('\n')

// ── Summary ───────────────────────────────────────────────────────────────────

console.log('\n─────────────────────────────────────────')
console.log(`  Normalized:  ${successes.toLocaleString()}`)
console.log(`  Skipped:     ${alreadyNormalized.toLocaleString()} (already normalized)`)
console.log(`  LLM failed:  ${failedNames.length.toLocaleString()}`)
if (failedNames.length > 0) {
  console.log('\n  Failed names (raw USDA description kept):')
  for (const f of failedNames) {
    console.log(`    [id=${f.id}] ${f.name}`)
  }
}
console.log('─────────────────────────────────────────')
console.log('Done.\n')

process.exit(0)
