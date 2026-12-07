/** Base for Food and Product input errors the API reports as a 400. `kind` matches the API's `invalid` error kind. */
export class FoodValidationError extends Error {
  readonly kind = 'invalid' as const
  constructor(message: string) {
    super(message)
    this.name = 'FoodValidationError'
  }
}
