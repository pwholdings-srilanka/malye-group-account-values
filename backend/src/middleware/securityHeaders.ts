import type { NextFunction, Request, Response } from 'express'

/**
 * A small, explicit set of secure HTTP headers. Hand-rolled rather than
 * adding the `helmet` package, since this backend only ever serves a JSON
 * API (never HTML) to a single trusted frontend origin and needs only a
 * few of helmet's defaults.
 */
export function securityHeaders(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
  next()
}
