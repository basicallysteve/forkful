/**
 * Pure planner for the foods_v2.csv load (#353 slice D, ADR-0036/0037): sheet rows + a snapshot of the
 * database in, a plan and a report out. It never touches the database; scripts/apply-foods-v2.ts reads the
 * snapshot and writes the plan.
 */

export type Source = 'manual' | 'open_food_facts' | 'usda'

export type SheetRow = {
  id: number
  name: string
  slug: string
  source: Source
  externalId: string | null
  dateAdded: string
  alternativeNames: string
  parentSheetId: number | null
  defaultChildSheetId: number | null
  calories: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  fiber: number | null
}

export type DbFood = {
  id: number
  name: string
  slug: string | null
  source: Source
  externalId: string | null
  dateAdded: string | null
  isParent: boolean
  parentFoodId: number | null
  defaultChildFoodId: number | null
  calories: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  fiber: number | null
}

export type Snapshot = {
  foods: DbFood[]
  altNames: { foodId: number; name: string }[]
  /** Slugs of every food, soft-deleted included: foods.slug is unique across all rows. Defaults to the live foods' slugs. */
  allSlugs?: string[]
}

/** A parent that already exists (`id`) or one the load must create (`name`); never a sheet id. */
export type ParentRef = { id: number } | { name: string }

/** `source`: the database the sheet was exported from (match by id + check). `other`: match by USDA id. */
export type Mode = 'source' | 'other'

/** The 18 brand and restaurant parents Steve dropped (ADR-0036, Q20): their children become Standalone. */
export const BRAND_PARENT_NAMES = [
  "McDonald's", 'KFC', 'Mars', 'Popeyes', "Denny's", 'Burger King', "Applebee's", 'Cracker Barrel',
  'Taco Bell', "Hershey's", 'Olive Garden', "Carrabba's Italian Grill", "T.G.I. Friday's", "Wendy's",
  'Hormel', 'Silk', 'V8', 'Subway',
]

const MAX_ALT_NAME = 100
const NUTRITION = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const

// ── CSV ───────────────────────────────────────────────────────────────────────

function parseCsvRecords(text: string): string[][] {
  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') inQuotes = false
      else field += c
    } else if (c === '"') inQuotes = true
    else if (c === ',') { record.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      record.push(field); field = ''
      records.push(record); record = []
    } else field += c
  }
  if (field !== '' || record.length) { record.push(field); records.push(record) }
  return records.filter((r) => r.length > 1 || r[0] !== '')
}

export function parseSheetCsv(csv: string): SheetRow[] {
  const [header, ...records] = parseCsvRecords(csv)
  const col = Object.fromEntries(header.map((h, i) => [h.trim(), i]))
  const text = (r: string[], k: string) => (r[col[k]] ?? '').trim()
  const num = (r: string[], k: string) => (text(r, k) === '' ? null : Number(text(r, k)))
  return records.map((r) => ({
    id: Number(text(r, 'id')),
    name: text(r, 'name'),
    slug: text(r, 'slug'),
    source: text(r, 'source') as Source,
    externalId: text(r, 'external_id') || null,
    dateAdded: text(r, 'date_added'),
    alternativeNames: text(r, 'alternative_names'),
    parentSheetId: num(r, 'parent_food_id'),
    defaultChildSheetId: num(r, 'default_child_id'),
    calories: num(r, 'calories'),
    protein: num(r, 'protein'),
    carbs: num(r, 'carbs'),
    fat: num(r, 'fat'),
    fiber: num(r, 'fiber'),
  }))
}

// ── Planner ───────────────────────────────────────────────────────────────────

export type FoodUpdate = {
  foodId: number
  sheetId: number
  /** Present only when the name changes. The slug is never changed (ADR-0036). */
  name?: string
  /** The name the food had in the snapshot; the rename only applies while the food still has it. */
  fromName?: string
  /** Present only when the parent changes; null makes the food Standalone. */
  parent?: ParentRef | null
}

export type PlannedAltName = { foodId: number; name: string; source: 'sheet' | 'rename' }

export type Plan = {
  parentInserts: { name: string; slug: string }[]
  foodUpdates: FoodUpdate[]
  defaultChildren: { parent: ParentRef; childFoodId: number }[]
  altNames: PlannedAltName[]
  changeCount: number
  report: {
    mismatched: { sheetId: number; name: string; reason: string }[]
    unmatched: { sheetId: number; name: string; reason: string }[]
    invalid: { sheetId: number; name: string; reason: string }[]
    tooLong: { sheetId: number; name: string }[]
    defaultChildSkipped: { sheetId: number; name: string; reason: string }[]
    nutritionDiffs: { sheetId: number; foodId: number }[]
    duplicateNames: { name: string; foodIds: number[]; newParents?: number }[]
    renamed: number
    parentsResolved: number
    madeStandalone: number
  }
}

const norm = (s: string) => s.trim().toLowerCase()
const seconds = (s: string | null) => (s ?? '').slice(0, 19)
const differs = (a: number | null, b: number | null) =>
  a === null || b === null ? a !== b : Math.abs(a - b) > 0.005

type Match = { db: DbFood } | { problem: 'mismatched' | 'unmatched'; reason: string }

function buildMatcher(snapshot: Snapshot, mode: Mode): (row: SheetRow) => Match {
  const live = snapshot.foods.filter((f) => !f.isParent)
  if (mode === 'source') {
    const byId = new Map(live.map((f) => [f.id, f]))
    return (row) => {
      const db = byId.get(row.id)
      if (!db) return { problem: 'unmatched', reason: 'no food with this id' }
      const same = row.source === 'manual'
        ? db.source === 'manual' && seconds(db.dateAdded) === seconds(row.dateAdded)
        : db.source === row.source && db.externalId === row.externalId
      return same ? { db } : { problem: 'mismatched', reason: row.source === 'manual' ? 'date added differs' : 'source or USDA id differs' }
    }
  }
  const byExternal = new Map<string, DbFood>()
  const manualByName = new Map<string, DbFood[]>()
  for (const f of [...live].sort((a, b) => a.id - b.id)) {
    if (f.externalId && f.source !== 'manual') {
      const key = `${f.source}:${f.externalId}`
      if (!byExternal.has(key)) byExternal.set(key, f)
    } else if (f.source === 'manual') {
      manualByName.set(f.name, [...(manualByName.get(f.name) ?? []), f])
    }
  }
  return (row) => {
    if (row.source !== 'manual') {
      const db = row.externalId ? byExternal.get(`${row.source}:${row.externalId}`) : undefined
      return db ? { db } : { problem: 'unmatched', reason: 'USDA id not in this database' }
    }
    const hits = manualByName.get(row.name) ?? []
    if (hits.length === 1) return { db: hits[0] }
    return { problem: 'unmatched', reason: hits.length ? 'several manual foods share this name' : 'manual food with this name not found' }
  }
}

function parseAltNames(cell: string): { names: string[] } | { error: string } {
  if (cell.trim() === '') return { names: [] }
  try {
    const parsed: unknown = JSON.parse(cell)
    if (!Array.isArray(parsed)) return { error: 'alternative_names is not a JSON array' }
    return { names: parsed.filter((n): n is string => typeof n === 'string').map((n) => n.trim()).filter(Boolean) }
  } catch {
    return { error: 'alternative_names is not valid JSON' }
  }
}

export function planFoodsV2(rows: SheetRow[], snapshot: Snapshot, mode: Mode): Plan {
  const sheetById = new Map(rows.map((r) => [r.id, r]))
  const parentSheetIds = new Set(rows.flatMap((r) => (r.parentSheetId != null ? [r.parentSheetId] : [])))
  const brands = new Set(BRAND_PARENT_NAMES.map(norm))
  const match = buildMatcher(snapshot, mode)

  // Existing Parent Foods, by name (lowest id wins).
  const existingParent = new Map<string, number>()
  for (const f of [...snapshot.foods].sort((a, b) => a.id - b.id)) {
    if (f.isParent && !existingParent.has(norm(f.name))) existingParent.set(norm(f.name), f.id)
  }
  const dbById = new Map(snapshot.foods.map((f) => [f.id, f]))
  const altSeen = new Map<number, Set<string>>()
  for (const a of snapshot.altNames) {
    altSeen.set(a.foodId, (altSeen.get(a.foodId) ?? new Set()).add(norm(a.name)))
  }

  const report: Plan['report'] = {
    mismatched: [], unmatched: [], invalid: [], tooLong: [], defaultChildSkipped: [], nutritionDiffs: [],
    duplicateNames: [], renamed: 0, parentsResolved: 0, madeStandalone: 0,
  }
  const foodUpdates: FoodUpdate[] = []
  const altNames: PlannedAltName[] = []
  const matchedDb = new Map<number, DbFood>() // sheet id -> database food
  const neededNewParents = new Map<string, SheetRow>() // normalised name -> sheet parent row
  const usedParents = new Set<string>()

  const parentRef = (p: SheetRow): ParentRef => {
    const id = existingParent.get(norm(p.name))
    if (id != null) return { id }
    neededNewParents.set(norm(p.name), p)
    return { name: p.name }
  }

  const addAlt = (db: DbFood, row: SheetRow, name: string, source: 'sheet' | 'rename', newName: string) => {
    if (name.length > MAX_ALT_NAME) { report.tooLong.push({ sheetId: row.id, name }); return }
    const key = norm(name)
    const seen = altSeen.get(db.id) ?? new Set<string>()
    if (key === norm(newName) || seen.has(key)) return
    altSeen.set(db.id, seen.add(key))
    altNames.push({ foodId: db.id, name, source })
  }

  for (const row of rows) {
    if (parentSheetIds.has(row.id)) continue // parent rows are resolved by name, never written by id
    const m = match(row)
    if ('problem' in m) {
      report[m.problem].push({ sheetId: row.id, name: row.name, reason: m.reason })
      continue
    }
    const db = m.db
    matchedDb.set(row.id, db)
    const update: FoodUpdate = { foodId: db.id, sheetId: row.id }

    if (row.name !== db.name) {
      update.name = row.name
      update.fromName = db.name
      report.renamed++
      addAlt(db, row, db.name, 'rename', row.name)
    }

    if (row.parentSheetId != null) {
      const parent = sheetById.get(row.parentSheetId)
      if (!parent) {
        report.invalid.push({ sheetId: row.id, name: row.name, reason: 'parent_food_id is not a row in the sheet' })
      } else if (brands.has(norm(parent.name))) {
        if (db.parentFoodId != null) { update.parent = null; report.madeStandalone++ }
      } else {
        const ref = parentRef(parent)
        usedParents.add(norm(parent.name))
        if ('name' in ref || ref.id !== db.parentFoodId) update.parent = ref
        else report.parentsResolved++
      }
    }

    const alt = parseAltNames(row.alternativeNames)
    if ('error' in alt) report.invalid.push({ sheetId: row.id, name: row.name, reason: alt.error })
    else for (const n of alt.names) addAlt(db, row, n, 'sheet', update.name ?? db.name)

    if (NUTRITION.some((k) => differs(row[k], db[k]))) report.nutritionDiffs.push({ sheetId: row.id, foodId: db.id })
    if (update.name !== undefined || update.parent !== undefined) foodUpdates.push(update)
  }

  // New parents (only those a matched child points at) with a slug that collides with nothing.
  const takenSlugs = new Set([...snapshot.foods.map((f) => f.slug ?? ''), ...(snapshot.allSlugs ?? [])].map((s) => s.toLowerCase()))
  const parentInserts: Plan['parentInserts'] = []
  for (const p of neededNewParents.values()) {
    const base = p.slug || norm(p.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    let slug = base
    for (let n = 1; takenSlugs.has(slug.toLowerCase()); n++) slug = n === 1 ? `${base}-parent` : `${base}-parent-${n}`
    takenSlugs.add(slug.toLowerCase())
    parentInserts.push({ name: p.name, slug })
  }

  // Default Child: must be one of the parent's own children in the sheet, and resolved in this database.
  const defaultChildren: Plan['defaultChildren'] = []
  for (const p of rows) {
    if (!parentSheetIds.has(p.id) || p.defaultChildSheetId == null || brands.has(norm(p.name))) continue
    if (!usedParents.has(norm(p.name))) continue
    const child = sheetById.get(p.defaultChildSheetId)
    if (!child || child.parentSheetId !== p.id) {
      report.invalid.push({ sheetId: p.id, name: p.name, reason: `default child ${p.defaultChildSheetId} is not one of this parent's own children` })
      continue
    }
    const childDb = matchedDb.get(child.id)
    if (!childDb) {
      report.defaultChildSkipped.push({ sheetId: p.id, name: p.name, reason: `default child ${child.name} was not matched in this database` })
      continue
    }
    const ref = parentRef(p)
    const current = 'id' in ref ? dbById.get(ref.id)?.defaultChildFoodId : null
    if (current !== childDb.id) defaultChildren.push({ parent: ref, childFoodId: childDb.id })
  }

  // Duplicate names after the load (allowed; listed for later admin merging).
  const finalName = new Map(snapshot.foods.map((f) => [f.id, f.name]))
  for (const u of foodUpdates) if (u.name !== undefined) finalName.set(u.foodId, u.name)
  const groups = new Map<string, { name: string; ids: number[]; newParents: number }>()
  const group = (name: string) => groups.get(norm(name)) ?? groups.set(norm(name), { name: norm(name), ids: [], newParents: 0 }).get(norm(name))!
  for (const [id, name] of finalName) group(name).ids.push(id)
  for (const p of parentInserts) group(p.name).newParents++
  for (const g of groups.values()) {
    if (g.ids.length + g.newParents > 1) {
      report.duplicateNames.push({ name: g.name, foodIds: g.ids, ...(g.newParents ? { newParents: g.newParents } : {}) })
    }
  }
  report.duplicateNames.sort((a, b) => a.name.localeCompare(b.name))

  return {
    parentInserts,
    foodUpdates,
    defaultChildren,
    altNames,
    changeCount: parentInserts.length + foodUpdates.length + defaultChildren.length + altNames.length,
    report,
  }
}
