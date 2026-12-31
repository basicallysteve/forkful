import { NextResponse } from 'next/server'
import { getPantryItemById, updatePantryItem, deletePantryItem } from '@/lib/pantry'
import { getSessionUser } from '@/lib/auth'
import { errorResponse } from '@/lib/http/errors'
import { taskRunner } from '@/lib/TaskRunner'
import type { UpdatePantryItemData } from '@/lib/pantry'
import { FillLevelRequestError, isSettableLevel } from '@forkful/core/utils/fillLevel'

type Params = { params: Promise<{ id: string }> }

function parseId(raw: string): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

type UpdateBody = {
  expirationDate?: string | null
  originalSizeAmount?: number
  originalSizeUnit?: string
  currentSizeAmount?: number
  currentSizeUnit?: string
  frozenDate?: string | null
  fillLevel?: unknown
}

function parseUpdateBody(body: UpdateBody): UpdatePantryItemData {
  const data: UpdatePantryItemData = {}
  if (body.expirationDate !== undefined) data.expirationDate = body.expirationDate ? new Date(body.expirationDate) : null
  if (body.frozenDate !== undefined) data.frozenDate = body.frozenDate ? new Date(body.frozenDate) : null
  if (body.originalSizeAmount !== undefined) data.originalSizeAmount = body.originalSizeAmount
  if (body.originalSizeUnit !== undefined) data.originalSizeUnit = body.originalSizeUnit
  if (body.currentSizeAmount !== undefined) data.currentSizeAmount = body.currentSizeAmount
  if (body.currentSizeUnit !== undefined) data.currentSizeUnit = body.currentSizeUnit
  if (body.fillLevel !== undefined) data.fillLevel = body.fillLevel as UpdatePantryItemData['fillLevel']
  return data
}

export async function GET(_request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id: rawId } = await params
  const id = parseId(rawId)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  try {
    const item = await getPantryItemById(id, user.userId)
    if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(item)
  } catch (err) {
    return errorResponse(err, 'pantry')
  }
}

async function update(request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id: rawId } = await params
  const id = parseId(rawId)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const body: UpdateBody = await request.json()
  // Same rule as creating: a Prepared Meal's per-serving size divides by it.
  if (body.originalSizeAmount !== undefined && !(typeof body.originalSizeAmount === 'number' && body.originalSizeAmount > 0)) {
    return NextResponse.json({ error: 'originalSizeAmount must be a positive number' }, { status: 400 })
  }
  if (body.fillLevel !== undefined && body.fillLevel !== null && !isSettableLevel(body.fillLevel)) {
    return NextResponse.json({ error: 'fillLevel must be full, partially_used, almost_empty, empty or null' }, { status: 400 })
  }
  // Back to Exact Tracking needs the amount the item now holds.
  if (body.fillLevel === null && typeof body.currentSizeAmount !== 'number') {
    return NextResponse.json({ error: 'currentSizeAmount is required when fillLevel is null' }, { status: 400 })
  }
  try {
    const updated = await taskRunner.run(() => updatePantryItem({ id, userId: user.userId, data: parseUpdateBody(body) }), 'pantry.update')
    if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(updated)
  } catch (err) {
    if (err instanceof FillLevelRequestError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
}

export const PUT = update
export const PATCH = update

export async function DELETE(_request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id: rawId } = await params
  const id = parseId(rawId)
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const deleted = await taskRunner.run(() => deletePantryItem(id, user.userId), 'pantry.delete')
  if (!deleted) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return new NextResponse(null, { status: 204 })
}
