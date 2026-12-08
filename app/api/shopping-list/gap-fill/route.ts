import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { fillPantryGapFromRecipe } from '@/lib/shoppingList'
import type { GapFillInclude } from '@/types/ShoppingList'

type GapFillBody = {
  recipeShortId?: string
  include?: unknown
}

// Amount range errors the data layer may raise once a shortfall is turned into a line; surfaced as a
// client error rather than a 500.
const VALIDATION_ERRORS = ['Amount must be greater than zero', 'Amount is too large']

function isGapFillInclude(value: unknown): value is GapFillInclude[] {
  return (
    Array.isArray(value) &&
    value.every(
      (i) => i !== null && typeof i === 'object' && Number.isInteger(i.foodId) && typeof i.unit === 'string' && i.unit.length > 0,
    )
  )
}

// Pantry-Gap Fill: add only the ingredients a recipe is short on to the user's active Shopping List.
export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: GapFillBody
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (typeof body?.recipeShortId !== 'string' || body.recipeShortId.trim().length === 0) {
    return NextResponse.json({ error: 'recipeShortId is required' }, { status: 400 })
  }

  const { include } = body
  if (include !== undefined && !isGapFillInclude(include)) {
    return NextResponse.json({ error: 'include must be an array of { foodId, unit }' }, { status: 400 })
  }

  try {
    const result = await taskRunner.run(() =>
      fillPantryGapFromRecipe(user.userId, (body.recipeShortId as string).trim(), { include })
    )

    if (result === null) return NextResponse.json({ error: 'Recipe not found' }, { status: 404 })

    // Gap-Fill Check: nothing was written, the client chooses which check lines to add and calls again.
    if ('needsCheck' in result) return NextResponse.json(result, { status: 200 })

    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    if (error instanceof Error && VALIDATION_ERRORS.includes(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    throw error
  }
}
