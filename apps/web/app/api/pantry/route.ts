import { NextResponse } from 'next/server'
import { getPantryItems, createPantryItem, deletePantryItems } from '@/lib/pantry'
import type { PantryQueryOptions } from '@forkful/core/types/PantryItem'
import { getSessionUser } from '@/lib/auth'
import { errorResponse } from '@/lib/http/errors'
import { taskRunner } from '@/lib/TaskRunner'
import { FillLevelRequestError, isFillLevel } from '@forkful/core/utils/fillLevel'
import type { FillLevel } from '@forkful/core/types/PantryItem'

type CreateBody = {
  sourceType?: 'food' | 'product'
  foodId?: number
  productId?: number
  expirationDate?: string | null
  originalSizeAmount: number
  originalSizeUnit?: string
  // Required unless a fillLevel is sent, which defaults it to the level's estimate.
  currentSizeAmount?: number
  currentSizeUnit?: string
  fillLevel?: FillLevel | null
}

type DeleteBody = {
  ids: number[]
}

const MAX_BULK_DELETE_IDS = 500

const VALID_STATUSES = new Set(['all', 'expired', 'expiring-soon', 'good'])
const VALID_SORT_BY = new Set(['name', 'expirationDate', 'addedDate', 'status'])
const VALID_SORT_DIR = new Set(['asc', 'desc'])

export async function GET(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(request.url)
  const options: PantryQueryOptions = {}

  const search = searchParams.get('search')
  if (search) options.search = search

  const status = searchParams.get('status')
  if (status && VALID_STATUSES.has(status)) options.status = status as PantryQueryOptions['status']

  const sortBy = searchParams.get('sortBy')
  if (sortBy && VALID_SORT_BY.has(sortBy)) options.sortBy = sortBy as PantryQueryOptions['sortBy']

  const sortDir = searchParams.get('sortDir')
  if (sortDir && VALID_SORT_DIR.has(sortDir)) options.sortDir = sortDir as PantryQueryOptions['sortDir']

  try {
    return NextResponse.json(await getPantryItems(user.userId, options))
  } catch (err) {
    return errorResponse(err, 'pantry')
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body: CreateBody = await request.json()

  const hasFoodId = Number.isInteger(body.foodId) && (body.foodId ?? 0) > 0
  const hasProductId = Number.isInteger(body.productId) && (body.productId ?? 0) > 0
  if (hasFoodId && hasProductId) {
    return NextResponse.json({ error: 'Provide either foodId or productId, not both' }, { status: 400 })
  }
  if (!hasFoodId && !hasProductId) {
    return NextResponse.json({ error: 'Either foodId or productId is required' }, { status: 400 })
  }
  const sourceType = body.sourceType ?? (hasFoodId ? 'food' : 'product')
  if (typeof body.originalSizeAmount !== 'number' || body.originalSizeAmount <= 0) {
    return NextResponse.json({ error: 'originalSizeAmount must be a positive number' }, { status: 400 })
  }
  // 'empty' is an action on an existing item, never a stored level, so it is not valid here.
  if (body.fillLevel != null && !isFillLevel(body.fillLevel)) {
    return NextResponse.json({ error: 'fillLevel must be full, partially_used, almost_empty or null' }, { status: 400 })
  }
  // A level without an amount is fine: the data layer defaults it to the level's estimate.
  const amountOptional = body.currentSizeAmount === undefined && !!body.fillLevel
  if (!amountOptional && (typeof body.currentSizeAmount !== 'number' || body.currentSizeAmount < 0)) {
    return NextResponse.json({ error: 'currentSizeAmount must be a non-negative number' }, { status: 400 })
  }
  if (body.expirationDate && isNaN(new Date(body.expirationDate).getTime())) {
    return NextResponse.json({ error: 'Invalid expirationDate' }, { status: 400 })
  }

  try {
    const item = await taskRunner.run(() => createPantryItem({
      ...body,
      sourceType,
      userId: user.userId,
      expirationDate: body.expirationDate ? new Date(body.expirationDate) : null,
    }),
      'pantry.create')
    return NextResponse.json(item, { status: 201 })
  } catch (err) {
    if (err instanceof FillLevelRequestError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
}

export async function DELETE(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body: DeleteBody = await request.json()
  
  // Validate ids array exists and is an array
  if (!body.ids || !Array.isArray(body.ids) || body.ids.length === 0) {
    return NextResponse.json({ error: 'Invalid request: ids array required' }, { status: 400 })
  }
  
  // Cap the number of IDs to prevent arbitrarily large queries
  if (body.ids.length > MAX_BULK_DELETE_IDS) {
    return NextResponse.json({ error: `Cannot delete more than ${MAX_BULK_DELETE_IDS} items at once` }, { status: 400 })
  }
  
  // Validate all elements are integers (fail fast)
  for (const id of body.ids) {
    if (typeof id !== 'number' || !Number.isInteger(id)) {
      return NextResponse.json({ error: 'All IDs must be integers' }, { status: 400 })
    }
  }
  
  const deletedIds = await taskRunner.run(() => deletePantryItems(body.ids, user.userId), 'pantry.delete-many')
  return NextResponse.json({ deletedIds }, { status: 200 })
}
