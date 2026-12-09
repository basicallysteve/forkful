import { NextResponse } from 'next/server'
import { deleteFoodLogEntry } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { isPositiveInteger } from '@forkful/core/utils/number'

type Params = { params: Promise<{ id: string }> }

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
