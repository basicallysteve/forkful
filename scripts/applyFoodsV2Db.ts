/** Database side of apply:foods-v2: read the snapshot the planner needs, write the plan it returns. */
import { sql, inArray, eq } from 'drizzle-orm'
import { db } from '@/db'
import { foods, foodAlternativeNames } from '@/db/schema'
import type { DbFood, ParentRef, Plan, Snapshot } from './applyFoodsV2'

type Row = Record<string, unknown>
const n = (v: unknown) => (v == null ? null : Number(v))

export async function loadSnapshot(): Promise<Snapshot> {
  const rows = (await db.execute(sql`
    select id, name, slug, source, external_id, date_added::text as date_added, is_parent, parent_food_id,
           default_child_food_id, calories, protein, carbs, fat, fiber
    from foods where date_deleted is null`)) as unknown as Row[]
  const foodRows: DbFood[] = rows.map((r) => ({
    id: Number(r.id), name: String(r.name), slug: (r.slug as string | null) ?? null, source: r.source as DbFood['source'],
    externalId: (r.external_id as string | null) ?? null, dateAdded: (r.date_added as string | null) ?? null,
    isParent: Boolean(r.is_parent), parentFoodId: n(r.parent_food_id), defaultChildFoodId: n(r.default_child_food_id),
    calories: n(r.calories), protein: n(r.protein), carbs: n(r.carbs), fat: n(r.fat), fiber: n(r.fiber),
  }))
  const altNames = await db.select({ foodId: foodAlternativeNames.foodId, name: foodAlternativeNames.name }).from(foodAlternativeNames)
  // Slugs are unique across ALL rows, so soft-deleted foods count when choosing a new parent's slug.
  const slugRows = (await db.execute(sql`select slug from foods where slug is not null`)) as unknown as Row[]
  return { foods: foodRows, altNames, allSlugs: slugRows.map((r) => String(r.slug)) }
}

const chunks = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))

const normName = (s: string) => s.trim().toLowerCase()

/** Writes the plan in one transaction. `renamesSkipped`: renames not applied because the food's name changed since the snapshot. */
export async function writePlan(plan: Plan): Promise<{ renamesSkipped: number }> {
  return db.transaction(async (tx) => {
    const newParentIds = new Map<string, number>()
    for (const p of plan.parentInserts) {
      const [row] = await tx.insert(foods).values({
        name: p.name, slug: p.slug, isParent: true, source: 'manual',
        calories: null, protein: null, carbs: null, fat: null, fiber: null, measurements: [],
      }).returning({ id: foods.id })
      newParentIds.set(normName(p.name), row.id)
    }
    const resolveRef = (ref: ParentRef): number => {
      if ('id' in ref) return ref.id
      const id = newParentIds.get(normName(ref.name))
      if (id === undefined) throw new Error(`No Parent Food was created for "${ref.name}"`)
      return id
    }

    const renames = plan.foodUpdates.filter((u) => u.name !== undefined)
    let renamed = 0
    for (const part of chunks(renames, 500)) {
      const done = (await tx.execute(sql`update foods f set name = v.name, date_updated = now()
        from (values ${sql.join(part.map((u) => sql`(${u.foodId}::int, ${u.name}::text, ${u.fromName ?? null}::text)`), sql`, `)}) as v(id, name, from_name)
        where f.id = v.id and f.name = v.from_name returning f.id`)) as unknown as Row[]
      renamed += done.length
    }

    const byParent = new Map<number | null, number[]>()
    for (const u of plan.foodUpdates) {
      if (u.parent === undefined) continue
      const target = u.parent === null ? null : resolveRef(u.parent)
      byParent.set(target, [...(byParent.get(target) ?? []), u.foodId])
    }
    for (const [parentId, ids] of byParent) {
      for (const part of chunks(ids, 1000)) {
        await tx.update(foods).set({ parentFoodId: parentId, dateUpdated: new Date() }).where(inArray(foods.id, part))
      }
    }

    for (const d of plan.defaultChildren) {
      await tx.update(foods).set({ defaultChildFoodId: d.childFoodId, dateUpdated: new Date() }).where(eq(foods.id, resolveRef(d.parent)))
    }

    for (const part of chunks(plan.altNames, 500)) {
      await tx.insert(foodAlternativeNames).values(part).onConflictDoNothing()
    }
    return { renamesSkipped: renames.length - renamed }
  })
}
