import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createRecipe, createRecipeStep, createRecipeSteps, getRecipeSteps, reorderRecipeSteps } from './recipes'

const connectionString = process.env.DATABASE_URL ||
  `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

const pool = new Pool({ connectionString })

async function makeRecipe(name: string) {
  return createRecipe({ name, meal: 'Dinner', description: '', ingredients: [], date_published: null, isPublic: false })
}

describe('recipe step positions under concurrency (#583)', () => {
  afterEach(async () => {
    await pool.query(`DELETE FROM "recipes" WHERE name LIKE 'ITest Steps%'`)
  })
  afterAll(async () => {
    await pool.end()
  })

  it('concurrent createRecipeStep calls get unique, contiguous positions', async () => {
    const recipe = await makeRecipe('ITest Steps Concurrent')
    const n = 9
    await Promise.all(Array.from({ length: n }, (_, i) => createRecipeStep(recipe.id, { content: `<p>step ${i}</p>` })))
    const steps = await getRecipeSteps(recipe.id)
    expect(steps.map((s) => s.position)).toEqual(Array.from({ length: n }, (_, i) => i))
  })

  it('createRecipeSteps assigns positions from the array order', async () => {
    const recipe = await makeRecipe('ITest Steps Bulk')
    const contents = Array.from({ length: 9 }, (_, i) => `<p>step ${i + 1}</p>`)
    await createRecipeSteps(recipe.id, contents.map((content) => ({ content })))
    const steps = await getRecipeSteps(recipe.id)
    expect(steps.map((s) => s.content)).toEqual(contents)
    expect(steps.map((s) => s.position)).toEqual(contents.map((_, i) => i))
  })

  it('createRecipeSteps appends after existing steps', async () => {
    const recipe = await makeRecipe('ITest Steps Append')
    await createRecipeStep(recipe.id, { content: '<p>first</p>' })
    await createRecipeSteps(recipe.id, [{ content: '<p>second</p>' }, { content: '<p>third</p>' }])
    const steps = await getRecipeSteps(recipe.id)
    expect(steps.map((s) => s.content)).toEqual(['<p>first</p>', '<p>second</p>', '<p>third</p>'])
    expect(steps.map((s) => s.position)).toEqual([0, 1, 2])
  })

  it('reorderRecipeSteps waits for the recipe row lock held by a concurrent step add', async () => {
    const recipe = await makeRecipe('ITest Steps Reorder Lock')
    const [a, b] = await createRecipeSteps(recipe.id, [{ content: '<p>a</p>' }, { content: '<p>b</p>' }])
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT id FROM "recipes" WHERE id = $1 FOR UPDATE', [recipe.id])
      let done = false
      const reorder = reorderRecipeSteps(recipe.id, [b.id, a.id]).then(() => { done = true })
      await new Promise((r) => setTimeout(r, 500))
      expect(done).toBe(false)
      await client.query('COMMIT')
      await reorder
    } finally {
      // No-op after COMMIT; releases the lock if the assertion above failed.
      await client.query('ROLLBACK').catch(() => undefined)
      client.release()
    }
    const steps = await getRecipeSteps(recipe.id)
    expect(steps.map((s) => s.id)).toEqual([b.id, a.id])
  })
})
