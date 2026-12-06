// Stub: the implementation lands in the next commit (tests first, #383).
import type { ContactResult } from '@/lib/resendContacts'

export type SyncRecipient = { email: string; name: string | null }
export type SyncSummary = { total: number; added: number; exists: number; unsubscribed: number; skipped: number; failed: number }

export function mergeRecipients(
  _entries: Array<{ email: string; name: string | null; marketingEmailOptIn: boolean }>,
  _users: Array<{ email: string; name: string | null; marketingEmailOptIn: boolean }>,
): SyncRecipient[] {
  return []
}
export async function runSync(_args: {
  recipients: SyncRecipient[]
  dryRun: boolean
  add: (r: SyncRecipient) => Promise<ContactResult>
}): Promise<SyncSummary> {
  return { total: 0, added: 0, exists: 0, unsubscribed: 0, skipped: 0, failed: 0 }
}
export function assertSyncAllowed(_args: { dryRun: boolean; env: Record<string, string | undefined> }): void {}
