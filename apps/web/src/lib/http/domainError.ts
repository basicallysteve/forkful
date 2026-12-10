/** Mirrors the failure kinds of the client's `ApiErrorKind` that a library function can raise. */
export type DomainErrorKind = 'invalid' | 'not_found' | 'conflict'

/**
 * A failure the caller can act on, thrown by a `src/lib` function. `publicMessage` is what the API
 * returns; `message` (the internal one) defaults to it. Routes never match on either: they pass the
 * error to `errorResponse`. Kept free of Next and the logger so libs can import it.
 */
export class DomainError extends Error {
  readonly kind: DomainErrorKind
  readonly publicMessage: string
  constructor(kind: DomainErrorKind, publicMessage: string, options?: { message?: string }) {
    super(options?.message ?? publicMessage)
    this.name = 'DomainError'
    this.kind = kind
    this.publicMessage = publicMessage
  }
}
