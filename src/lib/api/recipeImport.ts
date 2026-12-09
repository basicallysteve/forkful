import { apiFetch, ensureOk } from './errors'

/** Matches parsed recipe-import ingredients to Foods. Resolves with one result per ingredient. */
export async function apiResolveImportIngredients<TIngredient, TResult = unknown>(ingredients: TIngredient[]): Promise<TResult[]> {
  const res = await apiFetch('/api/recipes/import/resolve-ingredients', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ingredients }),
  })
  await ensureOk(res, 'Failed to resolve ingredients')
  const data = await res.json()
  return data.results
}
