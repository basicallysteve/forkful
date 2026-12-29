import { NextResponse } from 'next/server'
import { getRecipes, createRecipe } from '@/lib/recipes'
import { errorResponse } from '@/lib/http/errors'
import { taskRunner } from '@/lib/TaskRunner'
import { getSessionUser } from '@/lib/auth'
import type { Recipe } from '@forkful/core/types/Recipe'
import type { RecipeQueryOptions } from '@/lib/recipes'
import { parseQueryOptions } from '@forkful/core/utils/queryParams'
import { isForeignKeyViolation } from '@forkful/core/utils/dbErrors'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const session = await getSessionUser()
  const filters = parseQueryOptions<RecipeQueryOptions>(searchParams, {
    ingredient: (v) => v ?? undefined,
    published: (v) => v !== null ? v === 'true' : undefined,
    sortBy: (v) => (v as RecipeQueryOptions['sortBy']) ?? undefined,
    sortDir: (v) => (v as RecipeQueryOptions['sortDir']) ?? undefined,
  })
  try {
    return NextResponse.json(await getRecipes({ ...filters, viewerId: session?.userId }))
  } catch (err) {
    return errorResponse(err, 'recipes')
  }
}

export async function POST(request: Request) {
  const session = await getSessionUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body: Omit<Recipe, 'id'> = await request.json()
  const recipeData: Omit<Recipe, 'id'> = {
    ...body,
    userId: session.userId,
    isPublic: body.isPublic ?? false,
  }
  try {
    const recipe = await taskRunner.run(() => createRecipe(recipeData), 'recipe.create')
    return NextResponse.json(recipe, { status: 201 })
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      return NextResponse.json({ error: 'One or more ingredients reference a food that does not exist.' }, { status: 400 })
    }
    throw err
  }
}
