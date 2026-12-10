import { NextResponse } from 'next/server'
import { deleteFoodLogEntry, updateFoodLogEntry, type UpdateFoodLogEntryData } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { errorResponse, readJson } from '@/lib/http/errors'
import { isPositiveInteger } from '@forkful/core/utils/number'
import { MAX_LOG_AMOUNT } from '@forkful/core/utils/logEntryEdit'
import { isValidLogDate } from '@forkful/core/utils/dateHelpers'

type Params = { params: Promise<{ id: string }> }

type PatchBody = { amount?: unknown; unit?: unknown; mealSlot?: unknown; logDate?: unknown; updatePantry?: unknown }

// Soft-deletes one of the signed-in user's log entries. Another user's id answers 404, like a missing one.
export async function DELETE(_request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = Number((await params).id)
  if (!isPositiveInteger(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })

  const deleted = await taskRunner.run(() => deleteFoodLogEntry(id, user.userId), 'foodLog.delete')
  if (!deleted) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return new NextResponse(null, { status: 204 })
}

const bad = (error: string) => NextResponse.json({ error }, { status: 400 })

// Edits one of the signed-in user's log entries (#261): any of amount, unit, mealSlot, logDate, plus
// updatePantry to move the entry's Pantry Item stock by the change. Answers the updated entry with the
// pantry side effects (clearedPantryItems, levelChanges), like POST /api/log.
export async function PATCH(request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = Number((await params).id)
  if (!isPositiveInteger(id)) return bad('Invalid id')
  const parsed = await readJson<PatchBody>(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body ?? {}

  const patch: UpdateFoodLogEntryData = { id, userId: user.userId }
  if (body.amount !== undefined) {
    if (typeof body.amount !== 'number' || !Number.isFinite(body.amount) || body.amount <= 0) return bad('amount must be a positive number')
    if (body.amount > MAX_LOG_AMOUNT) return bad(`amount can be at most ${MAX_LOG_AMOUNT.toLocaleString('en-US')}`)
    patch.amount = body.amount
  }
  if (body.unit !== undefined) {
    if (typeof body.unit !== 'string' || body.unit.trim() === '') return bad('unit is required')
    patch.unit = body.unit.trim()
  }
  if (body.logDate !== undefined) {
    if (!isValidLogDate(body.logDate)) return bad('A valid logDate (YYYY-MM-DD) is required')
    patch.logDate = body.logDate
  }
  if (body.mealSlot !== undefined) {
    const slot = typeof body.mealSlot === 'string' ? body.mealSlot.trim() : ''
    if (slot === '' || slot.length > 50) return bad('mealSlot must be a 1-50 character Meal Slot label')
    patch.mealSlot = slot
  }
  if (body.updatePantry !== undefined) {
    if (typeof body.updatePantry !== 'boolean') return bad('updatePantry must be true or false')
    patch.updatePantry = body.updatePantry
  }
  if (patch.amount === undefined && patch.unit === undefined && patch.logDate === undefined && patch.mealSlot === undefined) {
    return bad('Nothing to change: send amount, unit, mealSlot or logDate')
  }

  try {
    const entry = await taskRunner.run(() => updateFoodLogEntry(patch), 'foodLog.update')
    return NextResponse.json(entry)
  } catch (err) {
    return errorResponse(err, 'food-log', {
      fallbackMessage: 'Could not save the log entry. Please try again.',
      attributes: { entryId: id },
    })
  }
}
