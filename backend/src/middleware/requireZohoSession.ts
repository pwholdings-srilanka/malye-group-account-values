import type { NextFunction, Request, Response } from 'express'
import { HttpError } from '../utils/httpError.js'

/**
 * Rejects a request outright when there is no authenticated Zoho session
 * at all (never connected, or already disconnected) — distinct from an
 * *expired* access token, which `ZohoTokenManager` is allowed to try to
 * renew. This only guards the "nothing to even attempt" case.
 */
export function requireZohoSession(req: Request, _res: Response, next: NextFunction): void {
  if (!req.session || !req.session.zoho) {
    next(
      new HttpError(
        401,
        'not_authenticated',
        'No authenticated Zoho Books session. Connect to Zoho Books first.',
      ),
    )
    return
  }
  next()
}
