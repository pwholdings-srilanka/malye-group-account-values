import type { NextFunction, Request, Response } from 'express'

/**
 * Minimal, explicit CORS middleware restricted to a single configured
 * frontend origin — no wildcard, no reflection of arbitrary origins. Kept
 * hand-rolled rather than pulling in the `cors` package, since the policy
 * here is a single fixed allowed origin with a small fixed method/header
 * set, which doesn't warrant an extra dependency.
 */
export function restrictedCors(allowedOrigin: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin
    if (origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Vary', 'Origin')
    }

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.status(204).end()
      return
    }

    next()
  }
}
