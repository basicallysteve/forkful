import { NextResponse } from 'next/server'
import { createFoodLogEntry, createPreparedMealLogEntry, getDailyLog } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { isPositiveInteger } from '@forkful/core/utils/number'
import { isValidRemainingAmount } from '@forkful/core/utils/pantryRemaining'
import { logInfo } from '@/lib/logger'
import { errorResponse, readJson } from '@/lib/http/errors'
import { isValidLogDate } from '@forkful/core/utils/dateHelpers'
import { parseEstimatedMacros } from '@forkful/core/utils/estimatedMacros'
import type { Macros } from '@forkful/core/types/FoodLogEntry'

// numeric(10, 2) holds at most 99,999,999.99; anything larger cannot be a pantry size.
const MAX_REMAINING = 99_999_999.99

type CreateBody = {
  sourceType?: 'food' | 'product' | 'prepared_meal'
  foodId?: number
  productId?: number
  pantryItemId?: number
  pantryRemainingAmount?: unknown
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

  const parsed = await readJson<CreateBody>(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body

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
  // Optional "I still have some left" amount for an over-amount log: a finite number between 0 and the item's
  // size (the item's size is checked in the transaction). Needs a pantry item to apply to.
  const hasRemaining = body.pantryRemainingAmount != null
  if (hasRemaining && (body.pantryItemId == null || !isValidRemainingAmount(body.pantryRemainingAmount, MAX_REMAINING))) {
    return NextResponse.json({ error: 'pantryRemainingAmount must be a number from 0 up to the pantry item size, and needs a pantryItemId' }, { status: 400 })
  }
  const pantryRemainingAmount = hasRemaining ? (body.pantryRemainingAmount as number) : undefined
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
      pantryRemainingAmount,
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
      pantryRemainingAmount,
      estimatedMacros,
    }), 'foodLog.create')
    // Example: constant message, IDs as attributes, no personal data.
    logInfo('food log entry created', { foodId: body.foodId, productId: body.productId, unit: body.unit.trim() })
    return NextResponse.json(entry, { status: 201 })
  } catch (err) {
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
    // Unknown errors are reported and answered with the approved wording; the raw driver message never reaches the client.
    return errorResponse(err, 'food-log', {
      fallbackMessage: 'Could not save the log entry. Please try again.',
      attributes: { foodId: body.foodId, productId: body.productId },
    })
  }
}
