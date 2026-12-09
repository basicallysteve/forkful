import { NextResponse } from 'next/server'
import { getRecipeByShortId, loadOwnedRecipe, getRecipeSteps, createRecipeStep, createRecipeSteps, reorderRecipeSteps } from '@/lib/recipes'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'

const MAX_BULK_STEPS = 200

type Params = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params
  const session = await getSessionUser()
  const recipe = await getRecipeByShortId(id, session?.userId)
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const steps = await getRecipeSteps(recipe.id)
  return NextResponse.json(steps)
}

export async function POST(request: Request, { params }: Params) {
  const { id } = await params
  const session = await getSessionUser()
  const owned = await loadOwnedRecipe(id, session)
  if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status })
  const recipe = owned.recipe

  const body: { title?: string; content: string; steps?: { title?: string; content: string }[] } = await request.json()
  // Bulk path: an ordered list gets positions from the array index in one transaction (#583).
  if (body.steps !== undefined) {
    if (!Array.isArray(body.steps) || body.steps.length === 0 || body.steps.length > MAX_BULK_STEPS || !body.steps.every((s) => s && typeof s.content === 'string')) {
      return NextResponse.json({ error: `steps must be an array of 1 to ${MAX_BULK_STEPS} { content: string } items` }, { status: 400 })
    }
    const created = await taskRunner.run(() => createRecipeSteps(recipe.id, body.steps!), 'recipe-step.create-many')
    return NextResponse.json(created, { status: 201 })
  }
  if (typeof body.content !== 'string') {
    return NextResponse.json({ error: 'content must be a string' }, { status: 400 })
  }
  const step = await taskRunner.run(() => createRecipeStep(recipe.id, body), 'recipe-step.create')
  return NextResponse.json(step, { status: 201 })
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params
  const session = await getSessionUser()
  const owned = await loadOwnedRecipe(id, session)
  if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status })
  const recipe = owned.recipe

  const body: { orderedIds: number[] } = await request.json()
  if (!Array.isArray(body.orderedIds) || !body.orderedIds.every((id) => Number.isInteger(id))) {
    return NextResponse.json({ error: 'orderedIds must be an array of integers' }, { status: 400 })
  }
  await taskRunner.run(() => reorderRecipeSteps(recipe.id, body.orderedIds), 'recipe-step.reorder')
  return new NextResponse(null, { status: 204 })
}
