import { NextResponse } from 'next/server'
import { getRecipeByShortId, loadOwnedRecipe, updateRecipe, deleteRecipe } from '@/lib/recipes'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { isForeignKeyViolation } from '@forkful/core/utils/dbErrors'
import type { Recipe } from '@forkful/core/types/Recipe'

type Params = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params
  const session = await getSessionUser()
  const recipe = await getRecipeByShortId(id, session?.userId)
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(recipe)
}

export async function PUT(request: Request, { params }: Params) {
  const { id } = await params
  const session = await getSessionUser()
  const owned = await loadOwnedRecipe(id, session)
  if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status })
  const existing = owned.recipe

  const body: Partial<Omit<Recipe, 'id'>> = await request.json()
  try {
    const updated = await taskRunner.run(() => updateRecipe(existing.id, body), 'recipe.update')
    return NextResponse.json(updated)
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      return NextResponse.json({ error: 'One or more ingredients reference a food that does not exist.' }, { status: 400 })
    }
    throw err
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params
  const session = await getSessionUser()
  const owned = await loadOwnedRecipe(id, session)
  if ('error' in owned) return NextResponse.json({ error: owned.error }, { status: owned.status })

  await taskRunner.run(() => deleteRecipe(owned.recipe.id), 'recipe.delete')
  return new NextResponse(null, { status: 204 })
}
