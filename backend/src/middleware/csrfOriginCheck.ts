import type { NextFunction, Request, Response } from 'express'
import { HttpError } from '../utils/httpError.js'

/**
 * Defense-in-depth CSRF protection for state-changing endpoints. The
 * primary protection is the session cookie's `SameSite=Lax` attribute,
 * which browsers already withhold from cross-site POST requests; this
 * middleware additionally rejects any POST whose `Origin` header (sent by
 * all modern browsers on cross-origin and same-origin fetches alike) does
 * not match the configured frontend origin.
 */
export function csrfOriginCheck(allowedOrigin: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const origin = req.headers.origin
    if (origin !== undefined && origin !== allowedOrigin) {
      next(new HttpError(403, 'csrf_origin_mismatch', 'Request origin was not recognized.'))
      return
    }
    next()
  }
}
