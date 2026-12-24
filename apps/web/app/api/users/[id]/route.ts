import { NextResponse, after } from 'next/server'
import { recordAdminEvent } from '@/lib/adminSignals'
import { captureError } from '@/lib/logger'
import { getSessionUser } from '@/lib/auth'
import {
  updateUserPreferences,
  updateMealSlots,
  updateUserEmail,
  updateUserPassword,
  updateUsername,
  updateEmailPreferences,
  updateShoppingPreferences,
  updateNutritionGoal,
  deactivateAccount,
  deleteAccount,
} from '@/lib/users'
import { taskRunner } from '@/lib/TaskRunner'
import type { RecipeSuggestionFrequency, PantryExpirationFrequency, NutritionGoal } from '@forkful/core/types/User'
import { isValidGoalValue } from '@forkful/core/types/User'
import { isPasswordStrong, PASSWORD_RULE_ERROR } from '@forkful/core/utils/password'
import { createRefreshProof } from '@/lib/sessionRevoke'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME_REGEX = /^[a-zA-Z0-9_-]{3,30}$/
const RECIPE_FREQUENCIES = new Set<string>(['never', 'weekly', 'monthly'])
const PANTRY_FREQUENCIES = new Set<string>(['never', 'daily', 'weekly'])
const NUTRITION_GOAL_FIELDS = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const

// A Nutrition Goal field is valid when it is null (unset) or a number storable in its column
// (see isValidGoalValue: whole numbers for calories, ≤2 decimals for macros, both bounded).
function isValidGoalField(field: (typeof NUTRITION_GOAL_FIELDS)[number], value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && isValidGoalValue(field, value))
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessionUser = await getSessionUser()
  if (!sessionUser) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  const targetId = Number(id)
  if (isNaN(targetId) || sessionUser.userId !== targetId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const body = await request.json()

    if (body.action === 'preferences') {
      if (
        !Array.isArray(body.cuisinePreferences) || !Array.isArray(body.dietaryRestrictions) ||
        body.cuisinePreferences.some((v: unknown) => typeof v !== 'string') ||
        body.dietaryRestrictions.some((v: unknown) => typeof v !== 'string')
      ) {
        return NextResponse.json({ error: 'Invalid preferences data' }, { status: 400 })
      }
      await taskRunner.run(() => updateUserPreferences(targetId, {
        cuisinePreferences: body.cuisinePreferences,
        dietaryRestrictions: body.dietaryRestrictions,
      }),
        'user.update-preferences')
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'mealSlots') {
      if (
        !Array.isArray(body.mealSlots) ||
        body.mealSlots.some((v: unknown) => typeof v !== 'string')
      ) {
        return NextResponse.json({ error: 'Invalid meal slots data' }, { status: 400 })
      }
      // Trim, drop blanks, and de-duplicate (case-insensitive) while preserving order.
      const seen = new Set<string>()
      const mealSlots: string[] = []
      for (const raw of body.mealSlots as string[]) {
        const trimmed = raw.trim()
        if (!trimmed) continue
        const key = trimmed.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        mealSlots.push(trimmed)
      }
      if (mealSlots.length === 0) {
        return NextResponse.json({ error: 'You need at least one meal slot' }, { status: 400 })
      }
      if (mealSlots.length > 20) {
        return NextResponse.json({ error: 'You can have at most 20 meal slots' }, { status: 400 })
      }
      if (mealSlots.some(s => s.length > 50)) {
        return NextResponse.json({ error: 'Meal slot names must be 50 characters or fewer' }, { status: 400 })
      }
      await taskRunner.run(() => updateMealSlots(targetId, mealSlots), 'user.update-meal-slots')
      return NextResponse.json({ ok: true, mealSlots })
    }

    if (body.action === 'username') {
      if (!body.username || !USERNAME_REGEX.test(body.username)) {
        return NextResponse.json({ error: 'Username must be 3–30 characters, alphanumeric with hyphens and underscores allowed' }, { status: 400 })
      }
      await taskRunner.run(() => updateUsername(targetId, body.username), 'user.update-username')
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'emailPreferences') {
      if (typeof body.marketingEmailOptIn !== 'boolean') {
        return NextResponse.json({ error: 'Invalid marketingEmailOptIn value' }, { status: 400 })
      }
      if (!RECIPE_FREQUENCIES.has(body.recipeSuggestionFrequency)) {
        return NextResponse.json({ error: 'Invalid recipeSuggestionFrequency value' }, { status: 400 })
      }
      if (!PANTRY_FREQUENCIES.has(body.pantryExpirationFrequency)) {
        return NextResponse.json({ error: 'Invalid pantryExpirationFrequency value' }, { status: 400 })
      }
      await taskRunner.run(() => updateEmailPreferences(targetId, {
        marketingEmailOptIn: body.marketingEmailOptIn,
        recipeSuggestionFrequency: body.recipeSuggestionFrequency as RecipeSuggestionFrequency,
        pantryExpirationFrequency: body.pantryExpirationFrequency as PantryExpirationFrequency,
      }),
        'user.update-email-preferences')
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'shoppingPreferences') {
      if (typeof body.enableShoppingListPricingCollection !== 'boolean') {
        return NextResponse.json({ error: 'Invalid enableShoppingListPricingCollection value' }, { status: 400 })
      }
      await taskRunner.run(() => updateShoppingPreferences(targetId, {
        enableShoppingListPricingCollection: body.enableShoppingListPricingCollection,
      }),
        'user.update-shopping-preferences')
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'nutritionGoal') {
      if (!NUTRITION_GOAL_FIELDS.every((field) => isValidGoalField(field, body[field]))) {
        return NextResponse.json({ error: 'Nutrition goal values must be non-negative numbers or blank (whole numbers for calories)' }, { status: 400 })
      }
      const goal: NutritionGoal = {
        calories: body.calories,
        protein: body.protein,
        carbs: body.carbs,
        fat: body.fat,
        fiber: body.fiber,
      }
      await taskRunner.run(() => updateNutritionGoal(targetId, goal), 'user.update-nutrition-goal')
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'email') {
      if (!body.email || !EMAIL_REGEX.test(body.email)) {
        return NextResponse.json({ error: 'A valid email address is required' }, { status: 400 })
      }
      await taskRunner.run(() => updateUserEmail(targetId, body.email), 'user.update-email')
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'password') {
      if (!body.currentPassword) {
        return NextResponse.json({ error: 'Current password is required' }, { status: 400 })
      }
      if (!body.newPassword || typeof body.newPassword !== 'string' || !isPasswordStrong(body.newPassword)) {
        return NextResponse.json({ error: PASSWORD_RULE_ERROR }, { status: 400 })
      }
      await taskRunner.run(() => updateUserPassword({ userId: targetId, currentPassword: body.currentPassword, newPassword: body.newPassword, exceptTokenId: sessionUser.accessTokenId }), 'user.update-password')
      // Only a cookie caller that just proved the current password gets the proof that lets its
      // browser stay signed in (see canRefreshSession). A bearer caller keeps its token instead.
      const refreshProof = sessionUser.accessTokenId ? undefined : await createRefreshProof(targetId)
      return NextResponse.json({ ok: true, ...(refreshProof ? { refreshProof } : {}) })
    }

    if (body.action === 'deactivate') {
      await taskRunner.run(() => deactivateAccount(targetId), 'user.deactivate')
      // After the response; never fails the request. This route is the user's own action (the waitlist-leave and 12-month cleanup callers are not).
      after(() => recordAdminEvent('account-deactivated', targetId).catch((error) => captureError(error, { area: 'admin-signals' })))
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'delete') {
      await taskRunner.run(() => deleteAccount(targetId), 'user.delete')
      // No user id: the row (and any FK target) is already gone.
      after(() => recordAdminEvent('account-deleted').catch((error) => captureError(error, { area: 'admin-signals' })))
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    const raw = error instanceof Error ? error.message : ''
    const SAFE_MESSAGES = new Set([
      'Email already in use',
      'Username already in use',
      'Invalid username format',
      'Current password is incorrect',
      'User not found',
    ])
    const message = SAFE_MESSAGES.has(raw) ? raw : 'Update failed'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
