import { NextResponse } from 'next/server'
import { FoodHierarchyError } from '@/lib/foods'
import { InvalidCaloriesError } from '@/lib/calories'

const CORE_NUTRITION_KEYS = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const
const HIERARCHY_CHECKS = ['foods_parent_has_no_parent', 'foods_nutrition_null_only_for_parent']

type Stored = Partial<Record<'isParent' | 'parentFoodId' | 'defaultChildFoodId' | (typeof CORE_NUTRITION_KEYS)[number], unknown>>

/**
 * True when the body changes the Food hierarchy (ADR-0036): only an admin may, as the catalog is shared
 * (ADR-0034). Pass the stored food on edits: the client PUTs the whole Food, so a hierarchy field or a
 * null nutrient that matches what is stored is not a change. On create there is nothing stored, so any
 * hierarchy field set to a value, or any null core nutrient, counts.
 */
export function touchesHierarchy(body: Record<string, unknown>, stored?: Stored): boolean {
  const changed = (k: keyof Stored, empty: unknown) => k in body && (body[k] ?? empty) !== (stored?.[k] ?? empty)
  return changed('isParent', false)
    || changed('parentFoodId', null)
    || changed('defaultChildFoodId', null)
    || CORE_NUTRITION_KEYS.some((k) => body[k] === null && (!stored || stored[k] != null))
}

type PgLike = { code?: string; constraint_name?: string; constraint?: string; cause?: unknown }

function isHierarchyCheckViolation(err: unknown): boolean {
  for (let e = err as PgLike | undefined, depth = 0; e && depth < 3; e = e.cause as PgLike | undefined, depth++) {
    const name = e.constraint_name ?? e.constraint
    if (e.code === '23514' && name && HIERARCHY_CHECKS.includes(name)) return true
  }
  return false
}

/** A 400 for a broken hierarchy rule (ours or Postgres's CHECK) or an unstorable calories value, or null when the error is something else. */
export function hierarchyErrorResponse(err: unknown): NextResponse | null {
  if (err instanceof FoodHierarchyError || err instanceof InvalidCaloriesError) return NextResponse.json({ error: err.message }, { status: 400 })
  if (isHierarchyCheckViolation(err)) {
    return NextResponse.json({ error: 'That change breaks the food hierarchy rules.' }, { status: 400 })
  }
  return null
}
