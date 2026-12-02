#!/usr/bin/env bun
/**
 * Apply data/foods_v2.csv (#353): new names, Parent Foods, parent links, Default Children and
 * Alternative Names (ADR-0036, ADR-0037). A guarded script, not a migration (ADR-0033).
 *
 * Usage:
 *   bun apply:foods-v2 [--dry-run]        # the database in .env.local (dev); matches by USDA id
 *   bun apply:foods-v2:prod [--dry-run]   # deliberately production (.env.production); matches by id + check
 *
 * --mode other (default): the database is not the sheet's source. Rows match by USDA id; manual rows only
 *   where the name is unchanged; the rest are reported as unmatched.
 * --mode source: the database is the sheet's source (production). Rows match by id, after a check that the
 *   source and USDA id (or, for manual rows, the date added) are unchanged. Needs SEED_ALLOW_PRODUCTION=1,
 *   so it only runs through the :prod command.
 * --report <file>: also write the full report as JSON.
 *
 * Idempotent: a second run plans 0 changes. Never touches nutrition and never runs the product linker.
 */
import { parseArgs } from 'node:util'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertSafeSeedTarget } from './seedGuard'
import { parseSheetCsv, planFoodsV2, type Mode, type Plan } from './applyFoodsV2'

const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    mode: { type: 'string', default: 'other' },
    file: { type: 'string', default: 'data/foods_v2.csv' },
    report: { type: 'string' },
  },
})

const productionEnvPath = resolve('.env.production')
assertSafeSeedTarget(
  process.env,
  existsSync(productionEnvPath) ? readFileSync(productionEnvPath, 'utf-8') : null,
)

if (values.mode !== 'source' && values.mode !== 'other') {
  console.error('--mode must be "source" or "other".')
  process.exit(1)
}
const mode: Mode = values.mode
if (mode === 'source' && process.env.SEED_ALLOW_PRODUCTION !== '1') {
  console.error('--mode source matches rows by id and is only for the sheet\'s own database (production). Use `bun apply:foods-v2:prod`.')
  process.exit(1)
}

const { loadSnapshot, writePlan } = await import('./applyFoodsV2Db')

function printReport(plan: Plan, dryRun: boolean) {
  const r = plan.report
  const list = <T,>(title: string, items: T[], show: (x: T) => string, max = 15) => {
    if (!items.length) return
    console.log(`\n${title} (${items.length}${items.length > max ? `, first ${max}` : ''})`)
    for (const x of items.slice(0, max)) console.log(`  ${show(x)}`)
  }
  console.log(`\n=== apply:foods-v2 (${dryRun ? 'DRY RUN, nothing written' : 'WRITTEN'}; mode ${mode}) ===`)
  console.log(`Parent Foods to create:        ${plan.parentInserts.length}`)
  console.log(`Foods renamed:                 ${r.renamed}`)
  console.log(`Foods to relink or unlink:     ${plan.foodUpdates.filter((u) => u.parent !== undefined).length} (of which made Standalone: ${r.madeStandalone})`)
  console.log(`Foods already correctly linked:${r.parentsResolved}`)
  console.log(`Default Children to set:       ${plan.defaultChildren.length}`)
  console.log(`Alternative Names to add:      ${plan.altNames.length} (rename ${plan.altNames.filter((a) => a.source === 'rename').length}, sheet ${plan.altNames.filter((a) => a.source === 'sheet').length})`)
  console.log(`Total changes planned:         ${plan.changeCount}`)
  console.log(`Mismatched (check failed):     ${r.mismatched.length}`)
  console.log(`Unmatched:                     ${r.unmatched.length}`)
  console.log(`Invalid:                       ${r.invalid.length}`)
  console.log(`Alternative names over 100:    ${r.tooLong.length}`)
  console.log(`Default Child not resolved:    ${r.defaultChildSkipped.length}`)
  console.log(`Nutrition differs (not applied): ${r.nutritionDiffs.length}`)
  console.log(`Duplicate names after load:    ${r.duplicateNames.length}`)
  list('Mismatched', r.mismatched, (x) => `#${x.sheetId} ${x.name}: ${x.reason}`)
  list('Unmatched', r.unmatched, (x) => `#${x.sheetId} ${x.name}: ${x.reason}`)
  list('Invalid', r.invalid, (x) => `#${x.sheetId} ${x.name}: ${x.reason}`)
  list('Alternative names over 100 characters', r.tooLong, (x) => `#${x.sheetId} ${x.name.slice(0, 60)}...`)
  list('Default Child not resolved', r.defaultChildSkipped, (x) => `#${x.sheetId} ${x.name}: ${x.reason}`)
  list('Duplicate names', r.duplicateNames, (x) => `${x.name} x${x.foodIds.length + (x.newParents ?? 0)} (ids ${x.foodIds.join(', ')}${x.newParents ? ' + new parent' : ''})`, 25)
}

const rows = parseSheetCsv(readFileSync(resolve(values.file!), 'utf-8'))
console.log(`Read ${rows.length} rows from ${values.file}`)
const plan = planFoodsV2(rows, await loadSnapshot(), mode)
printReport(plan, values['dry-run']!)
if (values.report) writeFileSync(resolve(values.report), JSON.stringify(plan, null, 2))
if (!values['dry-run'] && plan.changeCount > 0) {
  const { renamesSkipped } = await writePlan(plan)
  if (renamesSkipped) console.log(`\nRenames skipped (the food was renamed since the snapshot): ${renamesSkipped}`)
  console.log('\nDone.')
}
process.exit(0)
