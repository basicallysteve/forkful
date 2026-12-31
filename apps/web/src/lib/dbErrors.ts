/** True for a Postgres unique violation (23505), raw or wrapped as the `cause` of a DrizzleQueryError. */
export function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | null)?.code
  return code(err) === '23505' || code((err as { cause?: unknown } | null)?.cause) === '23505'
}
