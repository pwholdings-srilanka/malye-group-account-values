import type { NextFunction, Request, Response } from 'express'

/** Applied to authentication endpoints so sensitive responses are never cached. */
export function noStore(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store')
  next()
}
