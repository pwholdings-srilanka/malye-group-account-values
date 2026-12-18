import type { AppEnv } from '../types/env.types.js'
import type { RenewalErrorInfo, SessionRecord } from '../types/session.types.js'
import { sessionStore, type SessionStore } from './sessionStore.js'
import {
  refreshZohoAccessToken,
  type ZohoRefreshFailureCode,
} from './zohoOAuthClient.js'

/**
 * Proactive renewal threshold: an access token within this many
 * milliseconds of expiring is renewed before use, so an authenticated
 * backend operation never has to retry after hitting an expired token
 * mid-flight. 300 seconds matches the Phase 9.3 spec's default.
 */
export const RENEWAL_THRESHOLD_MS = 300_000

/**
 * Cooldown applied after a *temporary* renewal failure, so a burst of
 * concurrent or rapid-fire requests cannot hammer Zoho's token endpoint.
 * Chosen to comfortably clear a transient network blip or a brief 5xx
 * without making a user wait too long for the next attempt; it is
 * overridden by a documented `Retry-After` header when Zoho sends one.
 */
export const DEFAULT_RENEWAL_COOLDOWN_MS = 15_000

/**
 * Minimal, sanitized auth-lifecycle logging (Phase 9.3.1 §13). Logs only
 * the event name and a short, non-reversible session-id prefix — never a
 * full session id, access token, refresh token, client secret,
 * authorization code, or raw OAuth response body. Intended to make live
 * token renewal observable (Phase 9.3.1 §15) without exposing anything
 * sensitive.
 */
function logTokenEvent(event: string, sessionId: string, detail?: string): void {
  const sessionRef = sessionId.slice(0, 8)
  // eslint-disable-next-line no-console
  console.log(`[zoho-auth] ${event} session=${sessionRef}${detail ? ` ${detail}` : ''}`)
}

export type GetAccessTokenErrorCode =
  | 'no_session'
  | 'not_connected'
  | ZohoRefreshFailureCode
  | 'cooldown_active'

export interface GetAccessTokenSuccess {
  ok: true
  accessToken: string
  apiDomain: string
  accessTokenExpiresAt: number
  /** True if this call itself performed a renewal (not just read a valid token). */
  renewed: boolean
}

export interface GetAccessTokenFailure {
  ok: false
  code: GetAccessTokenErrorCode
  permanent: boolean
  message: string
  retryAfterMs?: number
}

export type GetAccessTokenResult = GetAccessTokenSuccess | GetAccessTokenFailure

interface CooldownEntry {
  until: number
}

/**
 * Reusable server-side Zoho access-token resolver. Never returns a token
 * to an HTTP response itself — callers (the status endpoint today; the
 * Phase 9.4 Organizations/Accounts-Payable endpoints next) use the result
 * internally to make their own authenticated Zoho API calls.
 *
 * Owns per-session single-flight renewal (so concurrent requests for the
 * same session share one Zoho call) and a per-session cooldown after a
 * temporary failure (so repeated calls don't hammer Zoho). Each session
 * renews independently — there is no global lock across sessions.
 */
export class ZohoTokenManager {
  private readonly inFlight = new Map<string, Promise<GetAccessTokenResult>>()
  private readonly cooldowns = new Map<string, CooldownEntry>()

  constructor(
    private readonly env: AppEnv,
    private readonly store: SessionStore = sessionStore,
  ) {}

  async getValidAccessToken(sessionId: string): Promise<GetAccessTokenResult> {
    const record = this.store.get(sessionId)
    if (!record) {
      return { ok: false, code: 'no_session', permanent: false, message: 'No active session.' }
    }

    const zoho = record.zoho
    if (!zoho) {
      return {
        ok: false,
        code: 'not_connected',
        permanent: false,
        message: 'No Zoho Books session is connected.',
      }
    }

    const now = Date.now()
    const expired = now >= zoho.accessTokenExpiresAt
    const needsRenewal = now >= zoho.accessTokenExpiresAt - RENEWAL_THRESHOLD_MS

    if (!needsRenewal) {
      return {
        ok: true,
        accessToken: zoho.accessToken,
        apiDomain: zoho.apiDomain,
        accessTokenExpiresAt: zoho.accessTokenExpiresAt,
        renewed: false,
      }
    }

    if (record.renewalDisabled) {
      if (!expired) {
        // Case D/E-adjacent: still within its validity window — keep using
        // it, but do not attempt a renewal we already know will fail.
        return {
          ok: true,
          accessToken: zoho.accessToken,
          apiDomain: zoho.apiDomain,
          accessTokenExpiresAt: zoho.accessTokenExpiresAt,
          renewed: false,
        }
      }
      return {
        ok: false,
        code: (record.lastRenewalError?.code as GetAccessTokenErrorCode) ?? 'invalid_refresh_token',
        permanent: true,
        message:
          record.lastRenewalError?.message ??
          'Automatic renewal is unavailable for this session. Reconnect to Zoho Books.',
      }
    }

    const cooldown = this.cooldowns.get(sessionId)
    if (cooldown && now < cooldown.until) {
      if (!expired) {
        return {
          ok: true,
          accessToken: zoho.accessToken,
          apiDomain: zoho.apiDomain,
          accessTokenExpiresAt: zoho.accessTokenExpiresAt,
          renewed: false,
        }
      }
      return {
        ok: false,
        code: 'cooldown_active',
        permanent: false,
        message: 'Zoho Books token renewal is temporarily on cooldown after a prior failure.',
        retryAfterMs: cooldown.until - now,
      }
    }

    if (!zoho.refreshToken) {
      if (!expired) {
        return {
          ok: true,
          accessToken: zoho.accessToken,
          apiDomain: zoho.apiDomain,
          accessTokenExpiresAt: zoho.accessTokenExpiresAt,
          renewed: false,
        }
      }
      return {
        ok: false,
        code: 'missing_refresh_token',
        permanent: true,
        message: 'No refresh token is available. Reconnect to Zoho Books.',
      }
    }

    const renewed = await this.renewWithSingleFlight(sessionId, record)

    if (renewed.ok) return renewed

    // A temporary failure while the current token is still valid: continue
    // using it rather than failing the caller outright (spec Case B/C).
    if (!renewed.permanent && !expired) {
      return {
        ok: true,
        accessToken: zoho.accessToken,
        apiDomain: zoho.apiDomain,
        accessTokenExpiresAt: zoho.accessTokenExpiresAt,
        renewed: false,
      }
    }

    return renewed
  }

  /**
   * Forces a renewal attempt immediately, bypassing the "is it near
   * expiry" check — but not any other safeguard: it still goes through
   * the same single-flight de-duplication, cooldown, and
   * renewal-disabled/permanent-failure gating as the normal path. Used
   * only for the narrow, bounded recovery case where Zoho rejects a
   * locally-still-valid access token with an HTTP 401 (see
   * `zohoBooksClient.ts`) — never call this in a loop or on every
   * request, which would defeat the point of the threshold check.
   */
  async forceRenew(sessionId: string): Promise<GetAccessTokenResult> {
    const record = this.store.get(sessionId)
    if (!record) {
      return { ok: false, code: 'no_session', permanent: false, message: 'No active session.' }
    }
    if (!record.zoho) {
      return {
        ok: false,
        code: 'not_connected',
        permanent: false,
        message: 'No Zoho Books session is connected.',
      }
    }
    if (record.renewalDisabled) {
      return {
        ok: false,
        code: (record.lastRenewalError?.code as GetAccessTokenErrorCode) ?? 'invalid_refresh_token',
        permanent: true,
        message:
          record.lastRenewalError?.message ??
          'Automatic renewal is unavailable for this session. Reconnect to Zoho Books.',
      }
    }
    const cooldown = this.cooldowns.get(sessionId)
    if (cooldown && Date.now() < cooldown.until) {
      return {
        ok: false,
        code: 'cooldown_active',
        permanent: false,
        message: 'Zoho Books token renewal is temporarily on cooldown after a prior failure.',
        retryAfterMs: cooldown.until - Date.now(),
      }
    }
    if (!record.zoho.refreshToken) {
      return {
        ok: false,
        code: 'missing_refresh_token',
        permanent: true,
        message: 'No refresh token is available. Reconnect to Zoho Books.',
      }
    }
    return this.renewWithSingleFlight(sessionId, record)
  }

  private renewWithSingleFlight(
    sessionId: string,
    record: SessionRecord,
  ): Promise<GetAccessTokenResult> {
    const existing = this.inFlight.get(sessionId)
    if (existing) {
      logTokenEvent('renewal_reused', sessionId)
      return existing
    }

    logTokenEvent('renewal_started', sessionId)
    const task = this.performRenewal(sessionId, record).finally(() => {
      this.inFlight.delete(sessionId)
    })
    this.inFlight.set(sessionId, task)
    return task
  }

  private async performRenewal(
    sessionId: string,
    record: SessionRecord,
  ): Promise<GetAccessTokenResult> {
    const zoho = record.zoho
    if (!zoho) {
      return { ok: false, code: 'not_connected', permanent: false, message: 'No Zoho Books session is connected.' }
    }

    const outcome = await refreshZohoAccessToken(this.env, zoho)

    if (outcome.ok) {
      const committed = this.store.commitRenewedTokens(sessionId, record, outcome.tokens)
      if (!committed) {
        // The session was disconnected/regenerated/expired while this
        // renewal was in flight. The new tokens are discarded — never
        // resurrect or overwrite whatever session now exists (or doesn't)
        // under this id.
        logTokenEvent('renewal_discarded_stale_session', sessionId)
        return {
          ok: false,
          code: 'no_session',
          permanent: false,
          message: 'The session ended before token renewal completed.',
        }
      }
      this.cooldowns.delete(sessionId)
      logTokenEvent('renewal_succeeded', sessionId)
      return {
        ok: true,
        accessToken: outcome.tokens.accessToken,
        apiDomain: outcome.tokens.apiDomain,
        accessTokenExpiresAt: outcome.tokens.accessTokenExpiresAt,
        renewed: true,
      }
    }

    const errorInfo: RenewalErrorInfo = {
      code: outcome.code,
      message: outcome.message,
      permanent: outcome.permanent,
      at: Date.now(),
    }
    this.store.recordRenewalFailure(sessionId, record, errorInfo)

    if (!outcome.permanent) {
      const cooldownMs = outcome.retryAfterMs ?? DEFAULT_RENEWAL_COOLDOWN_MS
      this.cooldowns.set(sessionId, { until: Date.now() + cooldownMs })
      logTokenEvent('renewal_failed_temporary', sessionId, `code=${outcome.code}`)
    } else {
      logTokenEvent('renewal_failed_permanent', sessionId, `code=${outcome.code}`)
      logTokenEvent('session_invalidated', sessionId, 'reason=permanent_renewal_failure')
    }

    return {
      ok: false,
      code: outcome.code,
      permanent: outcome.permanent,
      message: outcome.message,
      retryAfterMs: outcome.retryAfterMs,
    }
  }

  /** Clears any cooldown/in-flight bookkeeping for a session (e.g. on disconnect). */
  forget(sessionId: string): void {
    this.cooldowns.delete(sessionId)
    this.inFlight.delete(sessionId)
  }

  /**
   * Non-blocking read of the session's *current* access token, with no
   * renewal check, no Zoho call, and no side effects beyond the store's
   * own access-time bookkeeping. Used to detect whether a concurrent
   * request already renewed the session's token before deciding to force
   * a fresh renewal after a 401 — see `zohoBooksClient.ts`.
   */
  peekAccessToken(sessionId: string): string | null {
    return this.store.get(sessionId)?.zoho?.accessToken ?? null
  }
}
