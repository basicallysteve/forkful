import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/recipes', () => ({ getSavedRecipes: vi.fn(), getTopRecipes: vi.fn() }))
vi.mock('@/lib/pantry', () => ({ getExpiringPantryItems: vi.fn() }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import HomePage from './page'
import { getSessionUser } from '@/lib/auth'
import { getSavedRecipes, getTopRecipes } from '@/lib/recipes'
import { getExpiringPantryItems } from '@/lib/pantry'
import { captureError } from '@/lib/logger'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getExpiringPantryItems).mockResolvedValue([])
})

describe('home page when an optional read fails (#824)', () => {
  it('signed in: still renders, and reports the failed saved-recipes read', async () => {
    const boom = new Error('connection refused')
    vi.mocked(getSessionUser).mockResolvedValue({ userId: 1, username: 'maya', needsOnboarding: false } as never)
    vi.mocked(getSavedRecipes).mockRejectedValue(boom)
    const page = await HomePage()
    await act(async () => { render(page) })
    expect(await screen.findByText(/Welcome back/)).toBeInTheDocument()
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'home' }))
  })

  it('signed out: still renders when the popular-recipes read fails', async () => {
    const boom = new Error('connection refused')
    vi.mocked(getSessionUser).mockResolvedValue(null)
    vi.mocked(getTopRecipes).mockRejectedValue(boom)
    const page = await HomePage()
    await act(async () => { render(page) })
    expect(await screen.findByText('Your kitchen, organised.')).toBeInTheDocument()
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'home' }))
  })
})
