import { apiFetch, ensureOk, withFriendlyNetworkMessage } from './errors'

const FALLBACK = 'Something went wrong. Please try again.'

export type JoinWaitlistData = {
  email: string
  name: string
  marketingEmailOptIn: boolean
}

/** Joins the Waitlist. Throws an ApiError carrying the server's message when it rejects the input. */
export async function apiJoinWaitlist(data: JoinWaitlistData): Promise<void> {
  const res = await apiFetch('/api/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    credentials: 'same-origin',
  }).catch(withFriendlyNetworkMessage(FALLBACK))
  await ensureOk(res, FALLBACK)
}
