import type { User } from '@/types/User'

/**
 * Response body of `GET /api/users/me`: the signed-in User's profile, limited to what the
 * Profile page renders. Never includes the password hash, OAuth links or internal flags.
 * `id` is the string form of the user id, as `getUser` returns it.
 */
export type MeProfile = Pick<
  User,
  | 'username'
  | 'email'
  | 'hasPassword'
  | 'cuisinePreferences'
  | 'dietaryRestrictions'
  | 'mealSlots'
  | 'avatarUrl'
  | 'marketingEmailOptIn'
  | 'recipeSuggestionFrequency'
  | 'pantryExpirationFrequency'
  | 'enableShoppingListPricingCollection'
  | 'nutritionGoal'
> & { id: string }
