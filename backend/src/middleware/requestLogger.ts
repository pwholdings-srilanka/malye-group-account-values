import type { NextFunction, Request, Response } from 'express'

/**
 * Logs only method, path, status code, and duration. Never logs headers,
 * query strings, bodies, cookies, or any value that could carry a token,
 * authorization code, or client secret.
 */
export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const startedAtMs = Date.now()
  res.on('finish', () => {
    const durationMs = Date.now() - startedAtMs
    // eslint-disable-next-line no-console
    console.log(
      `${req.method} ${req.path} ${res.statusCode} ${durationMs}ms`,
    )
  })
  next()
}
