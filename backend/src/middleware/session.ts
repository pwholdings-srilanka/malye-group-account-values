import type { NextFunction, Request, Response } from 'express'
import { parseCookies, setCookie, type SetCookieOptions } from '../utils/cookies.js'
import { SESSION_COOKIE_NAME, sessionStore } from '../services/sessionStore.js'
import type { SessionRecord } from '../types/session.types.js'

declare module 'express-serve-static-core' {
  interface Request {
    session?: SessionRecord
  }
}

/**
 * Ensures every request has a server-side session, issuing a new one (and
 * setting its cookie) on first contact. `secure` cookies are only sent in
 * production — `localhost` over plain HTTP in development cannot carry a
 * `Secure` cookie, and `nodeEnv` is the explicit, documented signal for
 * that distinction rather than inferring it from the request.
 */
export function sessionMiddleware(nodeEnv: 'development' | 'production' | 'test') {
  const cookieOptions: SetCookieOptions = {
    secure: nodeEnv === 'production',
    sameSite: 'Lax',
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const cookies = parseCookies(req)
    const existingId = cookies[SESSION_COOKIE_NAME]
    let record = sessionStore.get(existingId)

    if (!record) {
      record = sessionStore.create()
      setCookie(res, SESSION_COOKIE_NAME, record.id, cookieOptions)
    }

    req.session = record
    next()
  }
}

export function getSessionCookieOptions(
  nodeEnv: 'development' | 'production' | 'test',
): SetCookieOptions {
  return { secure: nodeEnv === 'production', sameSite: 'Lax' }
}
