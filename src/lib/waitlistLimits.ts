// Stub so the failing tests (#371) compile; the implementation commit replaces it.
export const WAITLIST_IP_LIMIT = 5
export const WAITLIST_EMAIL_LIMIT = 3
export const WAITLIST_EMAIL_CAP = 5
export function waitlistIpKey(ip: string): string { return ip }
export function waitlistEmailKey(email: string): string { return email }
export async function checkWaitlistRateLimit(_input: { ip: string | null; email: string }): Promise<{ limited: boolean }> {
  return { limited: false }
}
export async function waitlistEmailCapReached(_now?: Date): Promise<boolean> {
  return false
}
