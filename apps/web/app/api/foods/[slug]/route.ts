import { NextResponse } from 'next/server'
import { getFoodBySlug, updateFood, deleteFood } from '@/lib/foods'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { touchesHierarchy, foodErrorResponse } from '@/lib/foodApiGuards'
import type { Food } from '@forkful/core/types/Food'

type Params = { params: Promise<{ slug: string }> }

export async function GET(_request: Request, { params }: Params) {
  const { slug } = await params
  const food = await getFoodBySlug(slug)
  if (!food) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(food)
}

export async function PUT(request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { slug } = await params
  const existing = await getFoodBySlug(slug)
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const body: Partial<Omit<Food, 'id'>> = await request.json()
  // Parent Foods and null nutrition shape the shared catalog, so they are admin-only (ADR-0036).
  if (touchesHierarchy(body, existing) && !isAdmin(user.userId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const updated = await taskRunner.run(() => updateFood(existing.id, body), 'food.update')
    return NextResponse.json(updated)
  } catch (err) {
    const invalid = foodErrorResponse(err)
    if (invalid) return invalid
    throw err
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // The catalog is shared, so deleting is admin-only (ADR-0034).
  if (!isAdmin(user.userId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { slug } = await params
  const existing = await getFoodBySlug(slug)
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  await taskRunner.run(() => deleteFood(existing.id), 'food.delete')
  return new NextResponse(null, { status: 204 })
}
