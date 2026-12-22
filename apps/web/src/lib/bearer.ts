/** The token from an `Authorization: Bearer <token>` header value, or null when it is not one. */
export function parseBearer(value: string | null | undefined): string | null {
  const match = value?.match(/^Bearer +(\S+)$/i)
  return match ? match[1] : null
}
