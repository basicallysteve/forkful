import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { planFoodsV2, parseSheetCsv, BRAND_PARENT_NAMES, type SheetRow, type DbFood, type Snapshot } from './applyFoodsV2'

const row = (o: Partial<SheetRow> & { id: number; name: string }): SheetRow => ({
  slug: o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  source: 'usda', externalId: String(o.id * 10), dateAdded: '2026-01-01 00:00:00.000000',
  alternativeNames: '[]', parentSheetId: null, defaultChildSheetId: null,
  calories: 100, protein: 1, carbs: 1, fat: 1, fiber: 1,
  ...o,
})
const food = (o: Partial<DbFood> & { id: number; name: string }): DbFood => ({
  slug: o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  source: 'usda', externalId: String(o.id * 10), dateAdded: '2026-01-01 00:00:00.000000',
  isParent: false, parentFoodId: null, defaultChildFoodId: null,
  calories: 100, protein: 1, carbs: 1, fat: 1, fiber: 1,
  ...o,
})
const snap = (foods: DbFood[], altNames: Snapshot['altNames'] = []): Snapshot => ({ foods, altNames })

describe('planFoodsV2 (source database mode)', () => {
  it('renames a row whose id and USDA id match, keeps the old name as a rename alt name, leaves the slug', () => {
    const plan = planFoodsV2([row({ id: 1, name: 'Ground Beef 80/20' })], snap([food({ id: 1, name: 'Beef, ground, 80% lean' })]), 'source')
    expect(plan.foodUpdates).toEqual([expect.objectContaining({ foodId: 1, name: 'Ground Beef 80/20' })])
    expect(plan.foodUpdates[0]).not.toHaveProperty('slug')
    expect(plan.altNames).toContainEqual({ foodId: 1, name: 'Beef, ground, 80% lean', source: 'rename' })
  })

  it('skips a row whose id matches but USDA id differs and lists it as mismatched', () => {
    const plan = planFoodsV2([row({ id: 1, name: 'New', externalId: '999' })], snap([food({ id: 1, name: 'Old', externalId: '111' })]), 'source')
    expect(plan.foodUpdates).toEqual([])
    expect(plan.report.mismatched.map((m) => m.sheetId)).toEqual([1])
  })

  it('checks a manual row by date added', () => {
    const rows = [row({ id: 1, name: 'Bao 2', source: 'manual', externalId: null, dateAdded: '2026-02-02 10:00:00.5' })]
    const bad = planFoodsV2(rows, snap([food({ id: 1, name: 'Bao', source: 'manual', externalId: null, dateAdded: '2026-03-03 10:00:00.5' })]), 'source')
    expect(bad.report.mismatched).toHaveLength(1)
    const ok = planFoodsV2(rows, snap([food({ id: 1, name: 'Bao', source: 'manual', externalId: null, dateAdded: '2026-02-02 10:00:00.5' })]), 'source')
    expect(ok.foodUpdates).toHaveLength(1)
  })

  it('lists a row whose id is not in the database as unmatched', () => {
    const plan = planFoodsV2([row({ id: 5, name: 'X' })], snap([]), 'source')
    expect(plan.report.unmatched.map((m) => m.sheetId)).toEqual([5])
  })
})

describe('planFoodsV2 (other database mode)', () => {
  it('matches a usda row with an unknown id by its USDA id', () => {
    const plan = planFoodsV2([row({ id: 1, name: 'Honey', externalId: '777' })], snap([food({ id: 42, name: 'Honey, raw', externalId: '777' })]), 'other')
    expect(plan.foodUpdates).toEqual([expect.objectContaining({ foodId: 42, name: 'Honey' })])
  })

  it('lists a manual row whose name changed as unmatched, and matches one with an unchanged name', () => {
    const rows = [
      row({ id: 1, name: 'Bao Buns', source: 'manual', externalId: null }),
      row({ id: 2, name: 'Gnocchi', source: 'manual', externalId: null, alternativeNames: '["Potato Dumplings"]' }),
    ]
    const plan = planFoodsV2(rows, snap([
      food({ id: 10, name: 'Bao', source: 'manual', externalId: null }),
      food({ id: 11, name: 'Gnocchi', source: 'manual', externalId: null }),
    ]), 'other')
    expect(plan.report.unmatched.map((m) => m.sheetId)).toEqual([1])
    expect(plan.altNames).toEqual([{ foodId: 11, name: 'Potato Dumplings', source: 'sheet' }])
  })
})

describe('parents', () => {
  const chicken = row({ id: 8500, name: 'Chicken', source: 'manual', externalId: null, calories: null })
  const child = row({ id: 1, name: 'Chicken Thigh', parentSheetId: 8500 })

  it('plans a missing parent as an insert and points its children at it, never at the sheet id', () => {
    const plan = planFoodsV2([chicken, child], snap([food({ id: 1, name: 'Chicken, thigh' })]), 'source')
    expect(plan.parentInserts.map((p) => p.name)).toEqual(['Chicken'])
    expect(plan.foodUpdates[0].parent).toEqual({ name: 'Chicken' })
    expect(JSON.stringify(plan)).not.toContain('8500')
  })

  it('resolves an existing parent by name instead of inserting', () => {
    const plan = planFoodsV2([chicken, child], snap([
      food({ id: 1, name: 'Chicken, thigh' }),
      food({ id: 77, name: 'chicken', isParent: true, source: 'manual', externalId: null, calories: null }),
    ]), 'source')
    expect(plan.parentInserts).toEqual([])
    expect(plan.foodUpdates[0].parent).toEqual({ id: 77 })
  })

  it('does not match a non-parent food with the parent name, and does not collide on slug', () => {
    const plan = planFoodsV2([chicken, child], snap([
      food({ id: 1, name: 'Chicken, thigh' }),
      food({ id: 9, name: 'Chicken', slug: 'chicken', source: 'manual', externalId: null }),
    ]), 'source')
    expect(plan.parentInserts).toHaveLength(1)
    expect(plan.parentInserts[0].slug).not.toBe('chicken')
  })

  it('does not reuse the slug of a soft-deleted food (slugs are unique across all rows)', () => {
    const snapshot: Snapshot = { foods: [food({ id: 1, name: 'Chicken, thigh' })], altNames: [], allSlugs: ['carrots', 'chicken'] }
    const plan = planFoodsV2([chicken, child], snapshot, 'source')
    expect(plan.parentInserts).toHaveLength(1)
    expect(plan.parentInserts[0].slug).not.toBe('chicken')
  })

  it('drops brand parents: the parent is not created and its children become Standalone', () => {
    expect(BRAND_PARENT_NAMES).toHaveLength(18)
    const mc = row({ id: 8501, name: "McDonald's", source: 'manual', externalId: null, calories: null })
    const big = row({ id: 2, name: 'Big Mac', parentSheetId: 8501 })
    const plan = planFoodsV2([mc, big], snap([food({ id: 2, name: 'Big Mac sandwich', parentFoodId: 55 })]), 'source')
    expect(plan.parentInserts).toEqual([])
    expect(plan.foodUpdates).toEqual([expect.objectContaining({ foodId: 2, parent: null })])
  })

  it('does not insert a parent when none of its children matched', () => {
    const plan = planFoodsV2([chicken, child], snap([]), 'source')
    expect(plan.parentInserts).toEqual([])
  })

  it('sets the default child when it is one of the parent\'s own children', () => {
    const p = { ...chicken, defaultChildSheetId: 1 }
    const plan = planFoodsV2([p, child], snap([food({ id: 1, name: 'Chicken, thigh' })]), 'source')
    expect(plan.defaultChildren).toEqual([{ parent: { name: 'Chicken' }, childFoodId: 1 }])
  })

  it('lists a default child that is not a child of that parent as invalid and sets nothing', () => {
    const other = row({ id: 3, name: 'Beef Steak' })
    const p = { ...chicken, defaultChildSheetId: 3 }
    const plan = planFoodsV2([p, child, other], snap([food({ id: 1, name: 'Chicken, thigh' }), food({ id: 3, name: 'Beef, steak' })]), 'source')
    expect(plan.defaultChildren).toEqual([])
    expect(plan.report.invalid).toContainEqual(expect.objectContaining({ sheetId: 8500, reason: expect.stringContaining('default child') }))
  })

  it('makes no change when the database already matches (idempotent)', () => {
    const p = { ...chicken, defaultChildSheetId: 1 }
    const plan = planFoodsV2([p, child], snap([
      food({ id: 1, name: 'Chicken Thigh', parentFoodId: 77 }),
      food({ id: 77, name: 'Chicken', isParent: true, defaultChildFoodId: 1, source: 'manual', externalId: null, calories: null }),
    ]), 'source')
    expect(plan.changeCount).toBe(0)
  })
})

describe('alternative names', () => {
  const run = (cell: string, existing: Snapshot['altNames'] = []) =>
    planFoodsV2([row({ id: 1, name: 'Ground Beef', alternativeNames: cell })], snap([food({ id: 1, name: 'Ground Beef' })], existing), 'source')

  it('dedupes case-insensitively', () => {
    expect(run('["A","a"]').altNames).toEqual([{ foodId: 1, name: 'A', source: 'sheet' }])
  })

  it('lists a malformed JSON cell as invalid and still applies the row\'s other changes', () => {
    const plan = planFoodsV2([row({ id: 1, name: 'New Name', alternativeNames: '[oops' })], snap([food({ id: 1, name: 'Old Name' })]), 'source')
    expect(plan.report.invalid).toContainEqual(expect.objectContaining({ sheetId: 1 }))
    expect(plan.foodUpdates[0]).toMatchObject({ foodId: 1, name: 'New Name' })
    expect(plan.altNames).toEqual([{ foodId: 1, name: 'Old Name', source: 'rename' }])
  })

  it('skips names over 100 characters and lists them', () => {
    const long = 'x'.repeat(101)
    const plan = run(JSON.stringify([long, 'ok']))
    expect(plan.altNames.map((a) => a.name)).toEqual(['ok'])
    expect(plan.report.tooLong).toEqual([{ sheetId: 1, name: long }])
  })

  it('skips names the food already has, and the food\'s own name', () => {
    const plan = run('["mince","Ground Beef"]', [{ foodId: 1, name: 'Mince' }])
    expect(plan.altNames).toEqual([])
  })
})

describe('report', () => {
  it('lists a rename that leaves duplicate names, case-insensitively', () => {
    const plan = planFoodsV2([row({ id: 1, name: 'Honey' })], snap([food({ id: 1, name: 'Honey, raw' }), food({ id: 2, name: 'honey', source: 'manual', externalId: null })]), 'source')
    expect(plan.report.duplicateNames).toEqual([{ name: 'honey', foodIds: [1, 2] }])
  })

  it('reports nutrition differences without changing nutrition', () => {
    const plan = planFoodsV2([row({ id: 1, name: 'A', calories: 200 })], snap([food({ id: 1, name: 'A', calories: 100 })]), 'source')
    expect(plan.report.nutritionDiffs).toEqual([{ sheetId: 1, foodId: 1 }])
    expect(plan.changeCount).toBe(0)
    expect(JSON.stringify(plan.foodUpdates)).not.toContain('calories')
  })
})

describe('apply:foods-v2 script guard', () => {
  it('npm scripts: dev uses .env.local without production access, :prod is deliberate', () => {
    const scripts = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf-8')).scripts
    expect(scripts['apply:foods-v2']).toContain('SEED_ALLOW_PRODUCTION=0')
    expect(scripts['apply:foods-v2']).toContain('--env-file .env.local')
    expect(scripts['apply:foods-v2:prod']).toContain('SEED_ALLOW_PRODUCTION=1')
    expect(scripts['apply:foods-v2:prod']).toContain('--env-file .env.production')
    expect(scripts['apply:foods-v2:prod']).toContain('--mode source')
  })

  it('refuses a production URL without :prod, before touching the database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'foods-v2-guard-'))
    writeFileSync(join(dir, '.env.production'), 'DATABASE_URL=postgres://prod-host.invalid/db\n')
    const res = spawnSync('bun', [resolve(__dirname, 'apply-foods-v2.ts'), '--dry-run'], {
      cwd: dir,
      env: { PATH: process.env.PATH, DATABASE_URL: 'postgres://prod-host.invalid/db', SEED_ALLOW_PRODUCTION: '0', NODE_ENV: 'test' },
      encoding: 'utf-8',
    })
    expect(res.status).not.toBe(0)
    expect(`${res.stderr}${res.stdout}`).toContain('points at production')
  })
})

describe('parseSheetCsv', () => {
  it('parses quoted JSON cells, blanks and the default_child_id column', () => {
    const csv = [
      'id,name,slug,calories,protein,carbs,fat,fiber,serving_size,serving_unit,measurements,saturated_fat,sugar,sodium,external_id,source,date_added,date_updated,date_deleted,density,alternative_names,parent_food_id,default_child_id',
      '1,"Ground, Beef",gb,238,19.00,0.00,18.00,0.00,100.00,g,"[{""unit"":""g""}]",,,,4051,open_food_facts,2026-06-10 01:23:44.186571,,,,"[""A"", ""b""]",8425,',
      '8425,Beef,beef,,,,,,,,,,,,,manual,2026-11-20 01:27:01.349,,,,[],,1',
    ].join('\n')
    const rows = parseSheetCsv(csv)
    expect(rows[0]).toMatchObject({ id: 1, name: 'Ground, Beef', externalId: '4051', parentSheetId: 8425, defaultChildSheetId: null, alternativeNames: '["A", "b"]', calories: 238 })
    expect(rows[1]).toMatchObject({ id: 8425, calories: null, externalId: null, defaultChildSheetId: 1 })
  })
})

describe('the foods_v2.csv sheet', () => {
  it('renames food 204 to "Reduced Sugar Jam", keeping the old name as a rename alt name and the slug', () => {
    const rows = parseSheetCsv(readFileSync(resolve(__dirname, '../data/foods_v2.csv'), 'utf-8'))
    const jam = rows.find((r) => r.id === 204)!
    const plan = planFoodsV2([jam], snap([food({ id: 204, name: 'Jam', slug: 'jam-reduced-sugar', externalId: jam.externalId })]), 'source')
    expect(plan.foodUpdates).toEqual([expect.objectContaining({ foodId: 204, name: 'Reduced Sugar Jam' })])
    expect(plan.foodUpdates[0]).not.toHaveProperty('slug')
    expect(plan.altNames).toContainEqual({ foodId: 204, name: 'Jam', source: 'rename' })
  })
})
