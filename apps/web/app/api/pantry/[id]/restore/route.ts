import { NextResponse } from 'next/server'
import { restorePantryItem } from '@/lib/pantry'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { isPositiveInteger } from '@forkful/core/utils/number'

type Params = { params: Promise<{ id: string }> }

// Undo for a used-up removal (#555): clears dateDeleted on the signed-in user's own item and returns it.
export async function POST(_request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = Number((await params).id)
  if (!isPositiveInteger(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })

  const item = await taskRunner.run(() => restorePantryItem(id, user.userId), 'pantry.restore')
  if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(item)
}
