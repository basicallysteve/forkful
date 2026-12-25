// Skeleton only: the real seam lands in the implementation commit (#816).
export type PwnedResult = boolean | 'unknown'

export interface PwnedPasswordsAdapter {
  check(password: string): Promise<PwnedResult>
}

export function createHttpAdapter(_fetchImpl?: typeof fetch): PwnedPasswordsAdapter {
  return { check: async () => 'unknown' }
}

export const fakeAdapter: PwnedPasswordsAdapter = { check: async () => false }

export function selectAdapter(_env: Record<string, string | undefined>): PwnedPasswordsAdapter {
  return fakeAdapter
}

export async function isPasswordPwned(_password: string): Promise<PwnedResult> {
  return false
}
