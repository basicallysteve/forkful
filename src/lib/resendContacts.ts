// Stub: the implementation lands in the next commit (tests first, #383).
export type ContactResult = 'added' | 'exists' | 'unsubscribed' | 'removed' | 'not-found' | 'skipped'
export type ContactCallOptions = { maxRetries?: number }

export async function addContact(_input: { email: string; name?: string | null }, _options?: ContactCallOptions): Promise<ContactResult> {
  return 'skipped'
}
export async function removeContact(_email: string, _options?: ContactCallOptions): Promise<ContactResult> {
  return 'skipped'
}
export async function safeAddContact(_input: { email: string; name?: string | null }): Promise<void> {}
export async function safeRemoveContact(_email: string): Promise<void> {}
