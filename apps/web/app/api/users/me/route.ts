import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth'
import { getUser } from '@/lib/users'
import type { MeProfile } from '@forkful/core/types/MeProfile'

// The signed-in User's profile. Auth goes only through getSessionUser, so the invite-only lock
// (ADR-0032) and, later, bearer Access Tokens (ADR-0040) apply here with no change to this route.
export async function GET() {
  const sessionUser = await getSessionUser()
  if (!sessionUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const user = await getUser(sessionUser.userId)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Picked field by field: the User type also carries the password hash and dates the Profile never shows.
  const profile: MeProfile = {
    id: String(user.id),
    username: user.username,
    email: user.email,
    hasPassword: user.hasPassword,
    cuisinePreferences: user.cuisinePreferences,
    dietaryRestrictions: user.dietaryRestrictions,
    mealSlots: user.mealSlots,
    avatarUrl: user.avatarUrl ?? null,
    marketingEmailOptIn: user.marketingEmailOptIn,
    recipeSuggestionFrequency: user.recipeSuggestionFrequency,
    pantryExpirationFrequency: user.pantryExpirationFrequency,
    enableShoppingListPricingCollection: user.enableShoppingListPricingCollection,
    nutritionGoal: user.nutritionGoal,
  }
  return NextResponse.json(profile)
}
