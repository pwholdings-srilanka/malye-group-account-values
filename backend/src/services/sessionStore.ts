import { generateSecureToken } from '../utils/secureToken.js'
import type {
  RenewalErrorInfo,
  SessionRecord,
  ZohoTokenRecord,
} from '../types/session.types.js'

export const SESSION_COOKIE_NAME = 'cfr_session'

/**
 * Development-only, in-memory session store (a `Map`). No persistence: a
 * backend restart invalidates every session and forces re-authentication —
 * this is documented, expected behavior for this phase, not a bug. A real
 * deployment would replace this with a shared store (e.g. Redis), but no
 * database is introduced here per the Phase 9.1/9.2 scope restriction.
 */
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>()

  create(): SessionRecord {
    const record: SessionRecord = {
      id: generateSecureToken(),
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
      zoho: null,
      renewalDisabled: false,
      lastRenewalError: null,
      lastSuccessfulRenewalAt: null,
    }
    this.sessions.set(record.id, record)
    return record
  }

  get(sessionId: string | undefined): SessionRecord | null {
    if (!sessionId) return null
    const record = this.sessions.get(sessionId)
    if (!record) return null
    if (Date.now() - record.createdAt > SESSION_TTL_MS) {
      this.sessions.delete(sessionId)
      return null
    }
    record.lastAccessedAt = Date.now()
    return record
  }

  setZohoTokens(sessionId: string, tokens: ZohoTokenRecord): void {
    const record = this.sessions.get(sessionId)
    if (!record) return
    record.zoho = tokens
    record.renewalDisabled = false
    record.lastRenewalError = null
  }

  /**
   * Atomically commits a renewed token to `record` only if it is still the
   * live record for `sessionId` — i.e. the session was not disconnected,
   * replaced (session regeneration issues a new object under a new id),
   * or expired since `record` was read. Returns `false` (and commits
   * nothing) otherwise, so a stale, in-flight renewal can never resurrect
   * or overwrite a session that has since moved on.
   */
  commitRenewedTokens(
    sessionId: string,
    record: SessionRecord,
    tokens: ZohoTokenRecord,
  ): boolean {
    const current = this.sessions.get(sessionId)
    if (!current || current !== record) return false
    current.zoho = tokens
    current.lastSuccessfulRenewalAt = Date.now()
    current.lastRenewalError = null
    return true
  }

  /**
   * Records a renewal failure on `record` if it is still the live record
   * for `sessionId`. Returns `false` if the session has since moved on.
   * Marking `renewalDisabled` never recreates or revives a session.
   */
  recordRenewalFailure(
    sessionId: string,
    record: SessionRecord,
    error: RenewalErrorInfo,
  ): boolean {
    const current = this.sessions.get(sessionId)
    if (!current || current !== record) return false
    current.lastRenewalError = error
    if (error.permanent) {
      current.renewalDisabled = true
    }
    return true
  }

  /**
   * Issues a fresh session id carrying over the given record's data, and
   * removes the old id. Used after successful authentication to prevent
   * session fixation (a pre-auth session id must never remain valid as a
   * post-auth, token-bearing session id).
   */
  regenerate(oldSessionId: string): SessionRecord {
    const existing = this.sessions.get(oldSessionId)
    this.sessions.delete(oldSessionId)
    const fresh: SessionRecord = {
      id: generateSecureToken(),
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
      zoho: existing?.zoho ?? null,
      // A fresh full OAuth authorization always resets renewal state, even
      // if the prior session had a permanently-disabled refresh token.
      renewalDisabled: false,
      lastRenewalError: null,
      lastSuccessfulRenewalAt: null,
    }
    this.sessions.set(fresh.id, fresh)
    return fresh
  }

  destroy(sessionId: string): void {
    this.sessions.delete(sessionId)
  }

  /** Removes every session older than its TTL. Call periodically. */
  cleanupExpired(): void {
    const now = Date.now()
    for (const [id, record] of this.sessions) {
      if (now - record.createdAt > SESSION_TTL_MS) {
        this.sessions.delete(id)
      }
    }
  }

  size(): number {
    return this.sessions.size
  }
}

export const sessionStore = new SessionStore()
