import { NextResponse } from 'next/server'
import { createFoodLogEntry, createPreparedMealLogEntry, getDailyLog } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { isPositiveInteger } from '@forkful/core/utils/number'
import { captureError, logInfo } from '@/lib/logger'
import { isValidLogDate } from '@forkful/core/utils/dateHelpers'
import { parseEstimatedMacros } from '@forkful/core/utils/estimatedMacros'
import type { Macros } from '@forkful/core/types/FoodLogEntry'

type CreateBody = {
  sourceType?: 'food' | 'product' | 'prepared_meal'
  foodId?: number
  productId?: number
  pantryItemId?: number
  amount?: number
  unit?: string
  logDate?: string
  mealSlot?: unknown
  estimatedMacros?: unknown
}

export async function GET(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const date = new URL(request.url).searchParams.get('date')
  if (!isValidLogDate(date)) {
    return NextResponse.json({ error: 'A valid date (YYYY-MM-DD) is required' }, { status: 400 })
  }

  const dailyLog = await getDailyLog(user.userId, date)
  return NextResponse.json(dailyLog)
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body: CreateBody = await request.json()

  // sourceType must agree with the id sent. The Log dialog omits it for Foods, so omitted means 'food'.
  const sourceType = body.sourceType ?? 'food'
  if (sourceType !== 'food' && sourceType !== 'product' && sourceType !== 'prepared_meal') {
    return NextResponse.json({ error: "sourceType must be 'food', 'product' or 'prepared_meal'" }, { status: 400 })
  }
  const isPreparedMeal = sourceType === 'prepared_meal'
  if (isPreparedMeal && (body.foodId != null || body.productId != null)) {
    return NextResponse.json({ error: "sourceType 'prepared_meal' takes a pantryItemId, not a foodId or productId" }, { status: 400 })
  }
  if (isPreparedMeal && !isPositiveInteger(body.pantryItemId)) {
    return NextResponse.json({ error: 'pantryItemId must be a positive integer' }, { status: 400 })
  }
  const isProduct = sourceType === 'product'
  if (!isPreparedMeal) {
    if (isProduct && body.foodId != null) {
      return NextResponse.json({ error: "sourceType 'product' takes a productId, not a foodId" }, { status: 400 })
    }
    if (!isProduct && body.productId != null) {
      return NextResponse.json({ error: "sourceType 'food' takes a foodId, not a productId" }, { status: 400 })
    }
    if (isProduct) {
      if (!isPositiveInteger(body.productId)) {
        return NextResponse.json({ error: 'productId must be a positive integer' }, { status: 400 })
      }
    } else if (!isPositiveInteger(body.foodId)) {
      return NextResponse.json({ error: 'foodId must be a positive integer' }, { status: 400 })
    }
  }
  if (body.pantryItemId != null && !isPositiveInteger(body.pantryItemId)) {
    return NextResponse.json({ error: 'pantryItemId must be a positive integer' }, { status: 400 })
  }
  if (typeof body.amount !== 'number' || !Number.isFinite(body.amount) || body.amount <= 0) {
    return NextResponse.json({ error: 'amount must be a positive number' }, { status: 400 })
  }
  if (typeof body.unit !== 'string' || body.unit.trim() === '') {
    return NextResponse.json({ error: 'unit is required' }, { status: 400 })
  }
  if (!isValidLogDate(body.logDate)) {
    return NextResponse.json({ error: 'A valid logDate (YYYY-MM-DD) is required' }, { status: 400 })
  }

  // Optional Estimated Nutrition for this entry only: calories required, the rest default to 0, none negative.
  let estimatedMacros: Macros | undefined
  if (body.estimatedMacros != null) {
    const parsed = parseEstimatedMacros(body.estimatedMacros)
    if (!parsed) {
      return NextResponse.json({ error: 'estimatedMacros needs calories; no value may be negative, calories are at most 99,999 and each gram value at most 9,999' }, { status: 400 })
    }
    estimatedMacros = parsed
  }

  // The slot is a required label snapshot: a trimmed 1-50 char string (the same cap the profile enforces on
  // slot names). A label outside the User's current set is still accepted (snapshot philosophy).
  const mealSlot = typeof body.mealSlot === 'string' ? body.mealSlot.trim() : ''
  if (body.mealSlot == null || mealSlot === '') {
    return NextResponse.json({ error: 'mealSlot is required: a 1-50 character Meal Slot label' }, { status: 400 })
  }
  if (mealSlot.length > 50) {
    return NextResponse.json({ error: 'mealSlot must be a 1-50 character string' }, { status: 400 })
  }

  try {
    const entry = await taskRunner.run(() => isPreparedMeal ? createPreparedMealLogEntry({
      userId: user.userId,
      pantryItemId: body.pantryItemId!,
      amount: body.amount!,
      unit: body.unit!.trim(),
      logDate: body.logDate!,
      mealSlot,
      estimatedMacros,
    }) : createFoodLogEntry({
      userId: user.userId,
      foodId: isProduct ? undefined : body.foodId,
      productId: isProduct ? body.productId : undefined,
      amount: body.amount!,
      unit: body.unit!.trim(),
      logDate: body.logDate!,
      mealSlot,
      pantryItemId: body.pantryItemId ?? undefined,
      estimatedMacros,
    }), 'foodLog.create')
    // Example: constant message, IDs as attributes, no personal data.
    logInfo('food log entry created', { foodId: body.foodId, productId: body.productId, unit: body.unit.trim() })
    return NextResponse.json(entry, { status: 201 })
  } catch (err) {
    if (err instanceof Error && err.message === 'Food not found') {
      return NextResponse.json({ error: 'Food not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'Recipe not found') {
      return NextResponse.json({ error: 'Recipe not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'Product not found') {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'Pantry item not found') {
      return NextResponse.json({ error: 'Pantry item not found' }, { status: 404 })
    }
    if (err instanceof Error && err.message === 'Pantry item does not match') {
      return NextResponse.json({ error: 'That pantry item is not the food or product being logged' }, { status: 400 })
    }
    if (err instanceof Error && err.message === 'Unit not convertible to pantry item') {
      return NextResponse.json({ error: "That unit cannot be converted to the pantry item's unit" }, { status: 400 })
    }
    if (err instanceof Error && err.message === 'Prepared meal has no servings made') {
      return NextResponse.json({ error: 'This prepared meal has no servings made. Edit it in your pantry before logging it.' }, { status: 400 })
    }
    if (err instanceof Error && err.message === 'Estimate not allowed') {
      return NextResponse.json({ error: 'Its nutrition is already computed, so it cannot be estimated' }, { status: 400 })
    }
    if (err instanceof Error && err.message === 'Invalid unit') {
      return NextResponse.json({ error: 'Invalid unit' }, { status: 400 })
    }
    // A user_id FK violation (Postgres 23503) means the session points at a user row that no longer
    // exists — a stale JWT after the account/DB was reseeded. Surface it as an auth problem with a
    // clear action, not a 500 that leaks the SQL.
    const cause = (err as { cause?: { code?: string; constraint_name?: string } }).cause
    if (cause?.code === '23503' && cause.constraint_name?.includes('user_id')) {
      return NextResponse.json(
        { error: 'Your session is out of date. Please sign out and sign back in.' },
        { status: 401 }
      )
    }
    // Never leak the raw query/driver message to the client; log server-side and return a clean 500.
    captureError(err, { area: 'food-log', attributes: { foodId: body.foodId, productId: body.productId } })
    return NextResponse.json({ error: 'Could not save the log entry. Please try again.' }, { status: 500 })
  }
}
