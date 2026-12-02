import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { planFoodsV2, type SheetRow } from '../../scripts/applyFoodsV2'
import { loadSnapshot, writePlan } from '../../scripts/applyFoodsV2Db'

const databaseUrl = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString: databaseUrl })

// Hard cleanup on purpose (ITest prefix, see CLAUDE.md). Alternative names cascade; children's parent is set null.
async function cleanup() {
  await pool.query(`DELETE FROM "foods" WHERE name LIKE 'ITest%'`)
}
afterEach(cleanup)
afterAll(async () => {
  await cleanup()
  await pool.end()
})

const sheet = (o: Partial<SheetRow> & { id: number; name: string }): SheetRow => ({
  slug: `itest-slug-${o.id}`, source: 'usda', externalId: null, dateAdded: '2026-01-01 00:00:00',
  alternativeNames: '[]', parentSheetId: null, defaultChildSheetId: null,
  calories: 100, protein: 1, carbs: 2, fat: 3, fiber: 4, ...o,
})

async function insertFood(name: string, source: string, externalId: string | null, slug: string) {
  const { rows } = await pool.query(
    `INSERT INTO foods (name, slug, source, external_id, calories, protein, carbs, fat, fiber) VALUES ($1,$2,$3,$4,100,1,2,3,4) RETURNING id`,
    [name, slug, source, externalId, ],
  )
  return rows[0].id as number
}

const plan = async (rows: SheetRow[]) => planFoodsV2(rows, await loadSnapshot(), 'other')

describe('apply:foods-v2 writer (integration, other-database mode)', () => {
  it('renames, creates the parent, links children, sets the default child, adds alt names, then is idempotent', async () => {
    const thigh = await insertFood('ITest Chicken, thigh, raw', 'usda', 'itest-ext-1', 'itest-chicken-thigh-raw')
    const breast = await insertFood('ITest Chicken, breast, raw', 'usda', 'itest-ext-2', 'itest-chicken-breast-raw')
    const rows = [
      sheet({ id: 900, name: 'ITest Chicken', slug: 'itest-chicken', source: 'manual', calories: null, defaultChildSheetId: 1 }),
      sheet({ id: 1, name: 'ITest Chicken Thigh', externalId: 'itest-ext-1', parentSheetId: 900, alternativeNames: '["ITest Thigh Meat","itest thigh meat"]' }),
      sheet({ id: 2, name: 'ITest Chicken, breast, raw', externalId: 'itest-ext-2', parentSheetId: 900, alternativeNames: 'not json' }),
    ]

    const first = await plan(rows)
    expect(first.report.invalid).toHaveLength(1)
    await writePlan(first)

    const { rows: foods } = await pool.query(`SELECT id, name, slug, parent_food_id, calories FROM foods WHERE id IN ($1,$2)`, [thigh, breast])
    const byId = new Map(foods.map((f) => [f.id, f]))
    expect(byId.get(thigh)).toMatchObject({ name: 'ITest Chicken Thigh', slug: 'itest-chicken-thigh-raw', calories: 100 })
    const { rows: [parent] } = await pool.query(`SELECT id, is_parent, calories, default_child_food_id FROM foods WHERE name = 'ITest Chicken'`)
    expect(parent).toMatchObject({ is_parent: true, calories: null, default_child_food_id: thigh })
    expect(byId.get(thigh).parent_food_id).toBe(parent.id)
    expect(byId.get(breast).parent_food_id).toBe(parent.id)
    const { rows: alts } = await pool.query(`SELECT name, source FROM food_alternative_names WHERE food_id = $1 ORDER BY name`, [thigh])
    expect(alts).toEqual([
      { name: 'ITest Chicken, thigh, raw', source: 'rename' },
      { name: 'ITest Thigh Meat', source: 'sheet' },
    ])

    const second = await plan(rows)
    expect(second.changeCount).toBe(0)
  })

  it('makes the child of a brand parent Standalone', async () => {
    const parent = await insertFood('ITest Placeholder Parent', 'manual', null, 'itest-placeholder-parent')
    await pool.query(`UPDATE foods SET is_parent = true, calories = null, protein = null, carbs = null, fat = null, fiber = null WHERE id = $1`, [parent])
    const child = await insertFood('ITest Big Thing', 'usda', 'itest-ext-3', 'itest-big-thing')
    await pool.query(`UPDATE foods SET parent_food_id = $1 WHERE id = $2`, [parent, child])
    const rows = [
      sheet({ id: 901, name: "McDonald's", source: 'manual', calories: null }),
      sheet({ id: 3, name: 'ITest Big Thing', externalId: 'itest-ext-3', parentSheetId: 901 }),
    ]
    await writePlan(await plan(rows))
    const { rows: [after] } = await pool.query(`SELECT parent_food_id FROM foods WHERE id = $1`, [child])
    expect(after.parent_food_id).toBeNull()
    expect((await plan(rows)).changeCount).toBe(0)
  })

  it('a dry run (plan only) writes nothing', async () => {
    await insertFood('ITest Dry', 'usda', 'itest-ext-4', 'itest-dry')
    const count = async () => (await pool.query(`SELECT (SELECT count(*) FROM foods) f, (SELECT count(*) FROM food_alternative_names) a`)).rows[0]
    const before = await count()
    const p = await plan([sheet({ id: 4, name: 'ITest Dry New', externalId: 'itest-ext-4', alternativeNames: '["ITest Dry Alt"]' })])
    expect(p.changeCount).toBeGreaterThan(0)
    expect(await count()).toEqual(before)
  })

  it('links children to a new parent whose ref differs only by case or spacing', async () => {
    const child = await insertFood('ITest Case Child', 'usda', 'itest-ext-5', 'itest-case-child')
    const p = await plan([sheet({ id: 5, name: 'ITest Case Child', externalId: 'itest-ext-5' })])
    await writePlan({
      ...p,
      parentInserts: [{ name: 'ITest Case Parent', slug: 'itest-case-parent' }],
      foodUpdates: [{ foodId: child, sheetId: 5, parent: { name: ' itest case PARENT ' } }],
      defaultChildren: [],
      altNames: [],
    })
    const { rows: [after] } = await pool.query(`SELECT p.name FROM foods c JOIN foods p ON p.id = c.parent_food_id WHERE c.id = $1`, [child])
    expect(after.name).toBe('ITest Case Parent')
  })

  it('throws and writes nothing when a parent ref was never inserted', async () => {
    const child = await insertFood('ITest Orphan Child', 'usda', 'itest-ext-6', 'itest-orphan-child')
    const p = await plan([])
    await expect(writePlan({
      ...p, parentInserts: [{ name: 'ITest Some Parent', slug: 'itest-some-parent' }],
      foodUpdates: [{ foodId: child, sheetId: 6, parent: { name: 'ITest Missing Parent' } }],
      defaultChildren: [], altNames: [],
    })).rejects.toThrow(/ITest Missing Parent/)
    const { rows } = await pool.query(`SELECT 1 FROM foods WHERE name = 'ITest Some Parent'`)
    expect(rows).toHaveLength(0)
  })

  it('skips a rename when the food was renamed since the snapshot, and reports how many', async () => {
    const stale = await insertFood('ITest Renamed Elsewhere', 'usda', 'itest-ext-7', 'itest-renamed-elsewhere')
    const fresh = await insertFood('ITest Old Name', 'usda', 'itest-ext-8', 'itest-old-name')
    const p = await plan([
      sheet({ id: 7, name: 'ITest Sheet Name A', externalId: 'itest-ext-7' }),
      sheet({ id: 8, name: 'ITest Sheet Name B', externalId: 'itest-ext-8' }),
    ])
    await pool.query(`UPDATE foods SET name = 'ITest Changed In Prod' WHERE id = $1`, [stale])
    const result = await writePlan(p)
    expect(result.renamesSkipped).toBe(1)
    const { rows } = await pool.query(`SELECT id, name FROM foods WHERE id IN ($1,$2)`, [stale, fresh])
    expect(new Map(rows.map((r) => [r.id, r.name]))).toEqual(new Map([[stale, 'ITest Changed In Prod'], [fresh, 'ITest Sheet Name B']]))
  })
})
