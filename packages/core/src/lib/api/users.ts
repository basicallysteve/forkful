import { apiErrorFor, apiFetch, ensureOk } from './errors'
import type { RecipeSuggestionFrequency, PantryExpirationFrequency, NutritionGoal } from '../../types/User'
import type { MeProfile } from '../../types/MeProfile'

export type SignUpData = {
  username: string
  email: string
  password: string
  cuisinePreferences: string[]
  dietaryRestrictions: string[]
  marketingEmailOptIn?: boolean
  /** The single-use code from the Invite Email link. */
  code?: string
}

/** Bad, used or missing invite code; the cause is never revealed. */
export class InviteInvalidError extends Error {
  constructor() {
    super('Invite is not valid')
    this.name = 'InviteInvalidError'
  }
}

export type SignUpResult = {
  id: string
  username: string
  email: string
}

/** Creates the account, or `{ waitlisted: true }` when the email has no Invite (the Waitlist answer). */
export async function apiSignUp(data: SignUpData): Promise<SignUpResult | { waitlisted: true }> {
  const res = await apiFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    credentials: 'same-origin',
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    if (body.code === 'invalid_invite') throw new InviteInvalidError()
    throw apiErrorFor(res.status, body.error ?? 'Registration failed')
  }
  const body = await res.json()
  if (body && body.ok === true && !('id' in body)) return { waitlisted: true }
  return body
}

/** The signed-in User's profile. Throws UnauthorizedError when signed out or Waitlisted. */
export async function apiFetchMe(signal?: AbortSignal): Promise<MeProfile> {
  const res = await apiFetch('/api/users/me', { credentials: 'same-origin', signal })
  await ensureOk(res, 'Failed to load profile')
  return res.json()
}

export async function apiLogout(): Promise<void> {
  await apiFetch('/api/logout', {
    method: 'POST',
    credentials: 'same-origin',
  })
}

async function patchUser(userId: string | number, body: object): Promise<Record<string, unknown>> {
  const res = await apiFetch(`/api/users/${userId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
  })
  await ensureOk(res, 'Update failed')
  const data = await res.json().catch(() => ({}))
  return data as Record<string, unknown>
}

export async function apiUpdatePreferences({ userId, cuisinePreferences, dietaryRestrictions }: { userId: string | number; cuisinePreferences: string[]; dietaryRestrictions: string[] }): Promise<void> {
  await patchUser(userId, { action: 'preferences', cuisinePreferences, dietaryRestrictions })
}

export async function apiUpdateMealSlots(userId: string | number, mealSlots: string[]): Promise<string[]> {
  const data = await patchUser(userId, { action: 'mealSlots', mealSlots })
  // The server trims/de-dupes; echo its normalized list back so the UI stays in sync.
  return Array.isArray(data.mealSlots) ? (data.mealSlots as string[]) : mealSlots
}

export async function apiUpdateUsername(userId: string | number, username: string): Promise<void> {
  await patchUser(userId, { action: 'username', username })
}

export async function apiUpdateEmailPreferences(userId: string | number, data: {
  marketingEmailOptIn: boolean
  recipeSuggestionFrequency: RecipeSuggestionFrequency
  pantryExpirationFrequency: PantryExpirationFrequency
}): Promise<void> {
  await patchUser(userId, { action: 'emailPreferences', ...data })
}

export async function apiUpdateShoppingPreferences(userId: string | number, data: {
  enableShoppingListPricingCollection: boolean
}): Promise<void> {
  await patchUser(userId, { action: 'shoppingPreferences', ...data })
}

export async function apiUpdateNutritionGoal(userId: string | number, goal: NutritionGoal): Promise<void> {
  await patchUser(userId, { action: 'nutritionGoal', ...goal })
}

export async function apiUpdateEmail(userId: string | number, email: string): Promise<void> {
  await patchUser(userId, { action: 'email', email })
}

export async function apiUpdatePassword({ userId, currentPassword, newPassword }: { userId: string | number; currentPassword: string; newPassword: string }): Promise<{ refreshProof?: string }> {
  const data = await patchUser(userId, { action: 'password', currentPassword, newPassword })
  // Cookie callers get a proof for the session update() call that keeps this browser signed in.
  return { refreshProof: typeof data.refreshProof === 'string' ? data.refreshProof : undefined }
}

export async function apiDeactivateAccount(userId: string | number): Promise<void> {
  await patchUser(userId, { action: 'deactivate' })
}

export async function apiDeleteAccount(userId: string | number): Promise<void> {
  await patchUser(userId, { action: 'delete' })
}

export async function apiSubmitAccountFeedback(userId: string | number, data: {
  action: 'deactivated' | 'deleted'
  reasons: string[]
  comment?: string
}): Promise<void> {
  const res = await apiFetch(`/api/users/${userId}/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    credentials: 'same-origin',
  })
  await ensureOk(res, 'Failed to save feedback')
}

export async function apiReactivateAccount(username: string, password: string): Promise<void> {
  const res = await apiFetch('/api/auth/reactivate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
    credentials: 'same-origin',
  })
  await ensureOk(res, 'Reactivation failed')
}

/** A picked image in React Native: FormData reads the file from `uri` (there is no File object on native). */
export type NativeUploadFile = { uri: string; name: string; type: string }

export async function apiUploadAvatar(userId: string | number, file: File | NativeUploadFile): Promise<{ url: string }> {
  const formData = new FormData()
  formData.append('file', file as Blob)
  const res = await apiFetch(`/api/users/${userId}/avatar`, {
    method: 'POST',
    body: formData,
    credentials: 'same-origin',
  })
  await ensureOk(res, 'Upload failed')
  return res.json()
}

export async function apiDeleteAvatar(userId: string | number): Promise<void> {
  const res = await apiFetch(`/api/users/${userId}/avatar`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  await ensureOk(res, 'Delete failed')
}
