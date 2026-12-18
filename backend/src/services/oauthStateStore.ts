import { generateSecureToken } from '../utils/secureToken.js'
import type { PendingOAuthState } from '../types/session.types.js'

const STATE_TTL_MS = 5 * 60 * 1000

/**
 * Server-side pending OAuth `state` values, each bound to the session that
 * initiated the authorization request. A state is valid exactly once: it
 * expires after `STATE_TTL_MS` and is deleted the first time it is
 * consumed, whether that consumption succeeds or fails, so it can never be
 * replayed.
 */
export class OAuthStateStore {
  private readonly states = new Map<string, PendingOAuthState>()

  issue(sessionId: string): string {
    const state = generateSecureToken()
    this.states.set(state, { sessionId, createdAt: Date.now(), used: false })
    return state
  }

  /**
   * Validates and immediately deletes `state`. Returns the session id it
   * was bound to, or `null` if the state is missing, expired, or already
   * used. Returns `null` (not the stored session id) when `expectedSessionId`
   * is given and does not match, to block cross-session state reuse.
   */
  consume(state: string | undefined, expectedSessionId?: string): string | null {
    if (!state) return null
    const pending = this.states.get(state)
    this.states.delete(state)
    if (!pending) return null
    if (pending.used) return null
    if (Date.now() - pending.createdAt > STATE_TTL_MS) return null
    if (expectedSessionId !== undefined && pending.sessionId !== expectedSessionId) return null
    return pending.sessionId
  }

  cleanupExpired(): void {
    const now = Date.now()
    for (const [state, pending] of this.states) {
      if (now - pending.createdAt > STATE_TTL_MS) {
        this.states.delete(state)
      }
    }
  }

  size(): number {
    return this.states.size
  }
}

export const oauthStateStore = new OAuthStateStore()
