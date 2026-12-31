import { NextResponse } from 'next/server'
import { getFoods, createFood } from '@/lib/foods'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { errorResponse } from '@/lib/http/errors'
import { taskRunner } from '@/lib/TaskRunner'
import { touchesHierarchy, foodErrorResponse } from '@/lib/foodApiGuards'
import type { Food } from '@forkful/core/types/Food'
import type { FoodQueryOptions } from '@/lib/foods'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const options: FoodQueryOptions = {}
  const search = searchParams.get('search')
  const sortBy = searchParams.get('sortBy') as FoodQueryOptions['sortBy']
  const sortDir = searchParams.get('sortDir') as FoodQueryOptions['sortDir']
  if (search) options.search = search
  if (sortBy) options.sortBy = sortBy
  if (sortDir) options.sortDir = sortDir
  try {
    return NextResponse.json(await getFoods(options))
  } catch (err) {
    return errorResponse(err, 'foods')
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body: Omit<Food, 'id'> = await request.json()
  // Parent Foods and null nutrition shape the shared catalog, so they are admin-only (ADR-0036).
  if (touchesHierarchy(body) && !isAdmin(user.userId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const food = await taskRunner.run(() => createFood(body), 'food.create')
    return NextResponse.json(food, { status: 201 })
  } catch (err) {
    const invalid = foodErrorResponse(err)
    if (invalid) return invalid
    throw err
  }
}
