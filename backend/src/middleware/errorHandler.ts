import type { NextFunction, Request, Response } from 'express'
import { HttpError } from '../utils/httpError.js'
import { sendError } from '../utils/apiResponse.js'

/**
 * Centralized error handler. Converts a known `HttpError` into its
 * standardized response; anything else becomes a generic 500 so no
 * unexpected internal error message (which could contain upstream details)
 * ever reaches the client.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  // Express only recognizes this as an error-handling middleware when it
  // declares all four parameters.
  _next: NextFunction,
): void {
  if (err instanceof HttpError) {
    sendError(res, err.status, err.code, err.message)
    return
  }

  // eslint-disable-next-line no-console
  console.error('Unhandled backend error:', err instanceof Error ? err.message : err)
  sendError(res, 500, 'internal_error', 'An unexpected server error occurred.')
}

export function notFoundHandler(req: Request, res: Response): void {
  sendError(res, 404, 'not_found', `No route for ${req.method} ${req.path}.`)
}
