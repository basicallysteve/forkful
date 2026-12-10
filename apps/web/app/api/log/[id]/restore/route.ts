import { NextResponse } from 'next/server'
import { restoreFoodLogEntry } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { isPositiveInteger } from '@forkful/core/utils/number'

type Params = { params: Promise<{ id: string }> }

// Undo for DELETE /api/log/[id]: clears dateDeleted on the signed-in user's own entry and returns it.
export async function POST(_request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = Number((await params).id)
  if (!isPositiveInteger(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })

  const entry = await taskRunner.run(() => restoreFoodLogEntry(id, user.userId), 'foodLog.restore')
  if (!entry) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(entry)
}
