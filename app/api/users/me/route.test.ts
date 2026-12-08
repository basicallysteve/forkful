import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetSessionUser = vi.fn()
const mockGetUser = vi.fn()
vi.mock('@/lib/auth', () => ({ getSessionUser: () => mockGetSessionUser() }))
vi.mock('@/lib/users', () => ({ getUser: (...a: unknown[]) => mockGetUser(...a) }))

import { GET } from './route'

const dbUser = {
  id: '7',
  username: 'agent_tester',
  email: 'agent@example.com',
  hasPassword: true,
  cuisinePreferences: ['Italian'],
  dietaryRestrictions: ['Vegetarian'],
  mealSlots: ['Breakfast', 'Dinner'],
  avatarUrl: 'https://example.com/a.png',
  marketingEmailOptIn: false,
  recipeSuggestionFrequency: 'weekly',
  pantryExpirationFrequency: 'daily',
  enableShoppingListPricingCollection: true,
  nutritionGoal: { calories: 2000, protein: 120, carbs: null, fat: null, fiber: 30 },
  dateAdded: new Date('2026-01-01'),
  dateDeleted: null,
  // Must never leak even if a lookup returned them.
  password: '$2b$10$hash',
}

describe('GET /api/users/me', () => {
  beforeEach(() => {
    mockGetSessionUser.mockReset()
    mockGetUser.mockReset()
  })

  it('returns the signed-in profile with the fields Profile renders', async () => {
    mockGetSessionUser.mockResolvedValue({ userId: 7 })
    mockGetUser.mockResolvedValue(dbUser)
    const res = await GET()
    expect(res.status).toBe(200)
    expect(mockGetUser).toHaveBeenCalledWith(7)
    expect(await res.json()).toEqual({
      id: '7',
      username: 'agent_tester',
      email: 'agent@example.com',
      hasPassword: true,
      cuisinePreferences: ['Italian'],
      dietaryRestrictions: ['Vegetarian'],
      mealSlots: ['Breakfast', 'Dinner'],
      avatarUrl: 'https://example.com/a.png',
      marketingEmailOptIn: false,
      recipeSuggestionFrequency: 'weekly',
      pantryExpirationFrequency: 'daily',
      enableShoppingListPricingCollection: true,
      nutritionGoal: { calories: 2000, protein: 120, carbs: null, fat: null, fiber: 30 },
    })
  })

  it('never includes the password hash or other internal fields', async () => {
    mockGetSessionUser.mockResolvedValue({ userId: 7 })
    mockGetUser.mockResolvedValue(dbUser)
    const body = await (await GET()).json()
    for (const key of ['password', 'dateAdded', 'dateDeleted']) expect(body).not.toHaveProperty(key)
  })

  it('answers 401 JSON when signed out', async () => {
    mockGetSessionUser.mockResolvedValue(null)
    const res = await GET()
    expect(res.status).toBe(401)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('answers 401 when the user row no longer exists', async () => {
    mockGetSessionUser.mockResolvedValue({ userId: 7 })
    mockGetUser.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
  })
})
