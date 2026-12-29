import { apiFetch, ensureOk, withFriendlyNetworkMessage } from './errors'

const FALLBACK = 'Something went wrong. Please try again.'

/** Admin only: flags the user for a password reset and signs out every device. Throws an ApiError (404 unknown user, 409 no password). */
export async function apiRequirePasswordReset(username: string): Promise<void> {
  const res = await apiFetch('/api/admin/users/require-password-reset', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  }).catch(withFriendlyNetworkMessage(FALLBACK))
  await ensureOk(res, FALLBACK)
}

/** The phrase an admin must type (and the route requires) to require a reset for all users. */
export const RESET_ALL_PHRASE = 'RESET ALL'

export type PasswordResetAllCounts = { affected: number; skippedOAuth: number }

/** Admin only: how many users "require a reset for all" would sign out (and how many Google-only accounts it skips). Changes nothing. */
export async function apiPreviewPasswordResetAll(): Promise<PasswordResetAllCounts> {
  const res = await apiFetch('/api/admin/users/require-password-reset-all', { credentials: 'same-origin' }).catch(
    withFriendlyNetworkMessage(FALLBACK),
  )
  await ensureOk(res, FALLBACK)
  return res.json()
}

/** Admin only: flags every user with a password except the caller and signs them out everywhere. `confirm` must be RESET_ALL_PHRASE. */
export async function apiRequirePasswordResetAll(): Promise<PasswordResetAllCounts> {
  const res = await apiFetch('/api/admin/users/require-password-reset-all', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: RESET_ALL_PHRASE }),
  }).catch(withFriendlyNetworkMessage(FALLBACK))
  await ensureOk(res, FALLBACK)
  return res.json()
}
