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
