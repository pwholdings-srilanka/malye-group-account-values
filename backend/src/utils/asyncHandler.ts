import type { NextFunction, Request, Response } from 'express'

/**
 * Express 4 does not forward a rejected promise from an async handler to
 * the error-handling middleware on its own; this wrapper does that, so a
 * handler can simply `throw` (e.g. an `HttpError`) instead of needing its
 * own try/catch + `next(err)` boilerplate.
 */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res, next).catch(next)
  }
}
