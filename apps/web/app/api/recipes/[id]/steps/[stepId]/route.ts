import { NextResponse } from 'next/server'
import { loadOwnedRecipe, updateRecipeStep, deleteRecipeStep } from '@/lib/recipes'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'

type Params = { params: Promise<{ id: string; stepId: string }> }

export async function PUT(request: Request, { params }: Params) {
  const { id, stepId } = await params
  const session = await getSessionUser()
  const owned = await loadOwnedRecipe(id, session)
  if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status })
  const recipe = owned.recipe

  const body: { title?: string | null; content?: string } = await request.json()
  const step = await taskRunner.run(() => updateRecipeStep({ stepId: Number(stepId), recipeId: recipe.id, data: body }), 'recipe-step.update')
  if (!step) return NextResponse.json({ error: 'Step not found' }, { status: 404 })
  return NextResponse.json(step)
}

export async function DELETE(_request: Request, { params }: Params) {
  const { id, stepId } = await params
  const session = await getSessionUser()
  const owned = await loadOwnedRecipe(id, session)
  if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status })
  const recipe = owned.recipe

  await taskRunner.run(() => deleteRecipeStep(Number(stepId), recipe.id), 'recipe-step.delete')
  return new NextResponse(null, { status: 204 })
}
