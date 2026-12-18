/**
 * Thrown by route handlers to produce a standardized error response via the
 * centralized error handler. Never construct one with a message containing
 * a secret, token, or raw upstream credential.
 */
export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}
