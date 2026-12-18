import type { Request, Response } from 'express'

/**
 * Hand-rolled cookie parsing/serialization — avoids adding the
 * `cookie`/`cookie-parser` packages for what is just reading and writing a
 * couple of simple, non-structured cookie values.
 */
export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie
  const result: Record<string, string> = {}
  if (!header) return result

  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!name) continue
    try {
      result[name] = decodeURIComponent(value)
    } catch {
      result[name] = value
    }
  }
  return result
}

export interface SetCookieOptions {
  maxAgeSeconds?: number
  secure: boolean
  sameSite: 'Lax' | 'Strict' | 'None'
}

export function setCookie(
  res: Response,
  name: string,
  value: string,
  options: SetCookieOptions,
): void {
  const segments = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly']
  segments.push(`SameSite=${options.sameSite}`)
  if (options.secure) segments.push('Secure')
  if (options.maxAgeSeconds !== undefined) {
    segments.push(`Max-Age=${options.maxAgeSeconds}`)
  }
  appendSetCookie(res, segments.join('; '))
}

export function clearCookie(res: Response, name: string, options: SetCookieOptions): void {
  const segments = [`${name}=`, 'Path=/', 'HttpOnly', 'Max-Age=0']
  segments.push(`SameSite=${options.sameSite}`)
  if (options.secure) segments.push('Secure')
  appendSetCookie(res, segments.join('; '))
}

function appendSetCookie(res: Response, cookie: string): void {
  const existing = res.getHeader('Set-Cookie')
  if (!existing) {
    res.setHeader('Set-Cookie', cookie)
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookie])
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookie])
  }
}
