import { describe, it, expect } from 'vitest'
import { toRecipeUrl, toSlug } from './slug'

describe('toSlug', () => {
  it('lowercases and joins words with hyphens', () => {
    expect(toSlug('Chicken Tikka Masala')).toBe('chicken-tikka-masala')
  })

  it('returns an empty string for empty or whitespace-only input', () => {
    expect(toSlug('')).toBe('')
    expect(toSlug('   ')).toBe('')
    expect(toSlug('\t\n')).toBe('')
  })

  it('trims leading and trailing whitespace', () => {
    expect(toSlug('  Pasta  ')).toBe('pasta')
  })

  it('collapses runs of whitespace, including tabs and newlines, to one hyphen', () => {
    expect(toSlug('a   b')).toBe('a-b')
    expect(toSlug('a\tb\nc')).toBe('a-b-c')
  })

  it('collapses repeated hyphens', () => {
    expect(toSlug('a---b')).toBe('a-b')
    expect(toSlug('a - b')).toBe('a-b')
  })

  it('strips leading and trailing hyphens', () => {
    expect(toSlug('-a-')).toBe('a')
    expect(toSlug('---a---')).toBe('a')
    expect(toSlug('!-a-!')).toBe('a')
  })

  it('removes punctuation without inserting a separator', () => {
    expect(toSlug("Mom's Mac & Cheese!")).toBe('moms-mac-cheese')
    expect(toSlug('a&b')).toBe('ab')
    expect(toSlug('a.b,c')).toBe('abc')
  })

  it('collapses hyphens left adjacent after punctuation is removed', () => {
    expect(toSlug('a-!-b')).toBe('a-b')
  })

  it('keeps digits', () => {
    expect(toSlug('7 Layer Dip')).toBe('7-layer-dip')
    expect(toSlug('2024')).toBe('2024')
  })

  it('keeps underscores', () => {
    expect(toSlug('snake_case name')).toBe('snake_case-name')
  })

  it('is idempotent on an already-formed slug', () => {
    expect(toSlug(toSlug('Hello, World!'))).toBe('hello-world')
  })

  // NOTE: current behavior. Accented letters are dropped, not transliterated ("cafe" would be friendlier).
  it('drops accented characters rather than transliterating them', () => {
    expect(toSlug('Café')).toBe('caf')
    expect(toSlug('Crème Brûlée')).toBe('crme-brle')
    expect(toSlug('Jalapeño Poppers')).toBe('jalapeo-poppers')
  })

  // NOTE: current behavior. Non-Latin names collapse to an empty slug, so two such recipes would collide.
  it('returns an empty string for names with only non-Latin or emoji characters', () => {
    expect(toSlug('日本語')).toBe('')
    expect(toSlug('🍕')).toBe('')
  })

  it('keeps the Latin part of mixed-script input', () => {
    expect(toSlug('Ramen 拉麺')).toBe('ramen')
  })
})

describe('toRecipeUrl', () => {
  it('builds /recipes/<shortId>/<slug>', () => {
    expect(toRecipeUrl('abc123', 'Chicken Soup!')).toBe('/recipes/abc123/chicken-soup')
  })

  // NOTE: current behavior. An empty slug leaves a trailing slash.
  it('leaves a trailing slash when the name slugs to empty', () => {
    expect(toRecipeUrl('abc123', '日本語')).toBe('/recipes/abc123/')
  })
})
