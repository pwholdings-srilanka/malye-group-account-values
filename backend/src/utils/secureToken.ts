import { randomBytes } from 'node:crypto'

/** Cryptographically secure, URL-safe random identifier (hex). */
export function generateSecureToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('hex')
}
