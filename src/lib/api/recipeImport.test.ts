import { describe, it, expect, vi } from 'vitest'
import { apiResolveImportIngredients } from './recipeImport'

describe('apiResolveImportIngredients', () => {
  it('posts the parsed ingredients and returns the results', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ results: [{ id: 1 }] }) } as Response)
    const parsed = [{ name: 'flour' }] as never
    expect(await apiResolveImportIngredients(parsed)).toEqual([{ id: 1 }])
    const [url, init] = vi.mocked(global.fetch).mock.calls[0]
    expect(url).toBe('/api/recipes/import/resolve-ingredients')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ ingredients: parsed })
  })

  it('throws when the server rejects', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as Response)
    await expect(apiResolveImportIngredients([])).rejects.toThrow('Failed to resolve ingredients')
  })
})
