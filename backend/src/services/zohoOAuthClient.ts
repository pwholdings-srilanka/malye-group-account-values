import type { AppEnv } from '../types/env.types.js'
import type { ZohoTokenRecord } from '../types/session.types.js'

/**
 * Hostnames Zoho's token exchange is allowed to report as the account's
 * API data-center domain (`api_domain` in the token response). Zoho hosts
 * accounts across several regional data centers, each with its own
 * `*.zohoapis.<tld>` API host; the callback/token response is not trusted
 * blindly — an `api_domain` outside this allowlist is rejected rather than
 * used to build further API requests.
 */
const TRUSTED_API_DOMAIN_SUFFIXES = [
  '.zohoapis.com',
  '.zohoapis.eu',
  '.zohoapis.in',
  '.zohoapis.com.au',
  '.zohoapis.jp',
  '.zohoapis.ca',
  '.zohoapis.sa',
]

export function isTrustedZohoApiDomain(apiDomain: string): boolean {
  let url: URL
  try {
    url = new URL(apiDomain)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  return TRUSTED_API_DOMAIN_SUFFIXES.some(
    (suffix) => url.hostname === suffix.slice(1) || url.hostname.endsWith(suffix),
  )
}

const PLACEHOLDER_VALUES = new Set([
  'REPLACE_WITH_SERVER_CLIENT_ID',
  'REPLACE_WITH_SERVER_CLIENT_SECRET',
])

export class ZohoCredentialsNotConfiguredError extends Error {
  constructor() {
    super(
      'Zoho Server-based OAuth credentials are not configured. Replace ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET in backend/.env with the real Server-based Application credentials.',
    )
    this.name = 'ZohoCredentialsNotConfiguredError'
  }
}

export function assertZohoCredentialsConfigured(env: AppEnv): void {
  if (
    PLACEHOLDER_VALUES.has(env.zoho.clientId) ||
    PLACEHOLDER_VALUES.has(env.zoho.clientSecret)
  ) {
    throw new ZohoCredentialsNotConfiguredError()
  }
}

/**
 * Builds the Zoho authorization-page URL. `access_type=offline` and
 * `prompt=consent` are included so Zoho issues a refresh token even on a
 * repeat authorization — per Zoho's documented server-based OAuth flow,
 * omitting `prompt=consent` on a second-or-later authorization can cause
 * the refresh token to be withheld.
 */
export function buildAuthorizationUrl(env: AppEnv, state: string): string {
  const params = new URLSearchParams({
    client_id: env.zoho.clientId,
    response_type: 'code',
    redirect_uri: env.zoho.redirectUri,
    scope: env.zoho.scope,
    access_type: 'offline',
    prompt: 'consent',
    state,
  })
  return `${env.zoho.authorizationEndpoint}?${params.toString()}`
}

interface RawTokenResponse {
  access_token?: unknown
  refresh_token?: unknown
  api_domain?: unknown
  expires_in?: unknown
  token_type?: unknown
  error?: unknown
}

export class ZohoTokenExchangeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZohoTokenExchangeError'
  }
}

const TOKEN_EXCHANGE_TIMEOUT_MS = 10_000

/**
 * Exchanges an authorization code for tokens via a server-side POST — this
 * is the one request in the whole flow that carries the Client Secret, and
 * it never happens anywhere but here.
 */
export async function exchangeCodeForTokens(
  env: AppEnv,
  code: string,
): Promise<ZohoTokenRecord> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: env.zoho.clientId,
    client_secret: env.zoho.clientSecret,
    code,
    redirect_uri: env.zoho.redirectUri,
  })

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), TOKEN_EXCHANGE_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(env.zoho.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ZohoTokenExchangeError('Timed out contacting Zoho\'s token endpoint.')
    }
    throw new ZohoTokenExchangeError('Network error contacting Zoho\'s token endpoint.')
  } finally {
    clearTimeout(timeout)
  }

  let payload: RawTokenResponse
  try {
    payload = (await response.json()) as RawTokenResponse
  } catch {
    throw new ZohoTokenExchangeError('Zoho\'s token endpoint returned a malformed response.')
  }

  if (!response.ok || typeof payload.error === 'string') {
    throw new ZohoTokenExchangeError(
      `Zoho rejected the authorization code${typeof payload.error === 'string' ? `: ${payload.error}` : '.'}`,
    )
  }

  if (typeof payload.access_token !== 'string' || payload.access_token.length === 0) {
    throw new ZohoTokenExchangeError('Zoho\'s token response did not include an access token.')
  }
  if (typeof payload.api_domain !== 'string' || !isTrustedZohoApiDomain(payload.api_domain)) {
    throw new ZohoTokenExchangeError(
      'Zoho\'s token response reported an untrusted or missing API domain.',
    )
  }
  const expiresInSeconds =
    typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in)
      ? payload.expires_in
      : 3600

  const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : null

  return {
    accessToken: payload.access_token,
    refreshToken,
    apiDomain: payload.api_domain,
    accessTokenExpiresAt: Date.now() + expiresInSeconds * 1000,
  }
}

/**
 * Failure classification for a refresh-token exchange. Only `invalid_code`
 * is documented (https://www.zoho.com/books/api/v3/oauth/#overview) as the
 * signal for a revoked/expired/invalid refresh token on this grant, so it
 * is the only case treated as a permanent, reconnect-requiring failure.
 * `invalid_client` is also permanent but is a *configuration* problem
 * (wrong Client ID/Secret) — not something reconnecting via Zoho's consent
 * screen fixes — so it is kept as its own code rather than folded into
 * "invalid_refresh_token". Everything else (network errors, timeouts,
 * non-2xx/5xx, the documented rate-limit response, and any other or
 * malformed payload) is treated as temporary: Zoho's docs do not document
 * those as proof the refresh token itself is dead, so retrying later is
 * the conservative, non-destructive choice.
 */
export type ZohoRefreshFailureCode =
  | 'missing_refresh_token'
  | 'invalid_refresh_token'
  | 'invalid_client_config'
  | 'rate_limited'
  | 'network_error'
  | 'timeout'
  | 'http_error'
  | 'malformed_response'
  | 'untrusted_domain'

export interface ZohoRefreshSuccess {
  ok: true
  tokens: ZohoTokenRecord
}

export interface ZohoRefreshFailure {
  ok: false
  permanent: boolean
  code: ZohoRefreshFailureCode
  /** Safe, non-sensitive — never includes the raw upstream error body. */
  message: string
  httpStatus?: number
  /** From a `Retry-After` response header, when present and parseable. */
  retryAfterMs?: number
}

export type ZohoRefreshOutcome = ZohoRefreshSuccess | ZohoRefreshFailure

const REFRESH_TIMEOUT_MS = 10_000

function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined
  const seconds = Number(headerValue)
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
  const dateMs = Date.parse(headerValue)
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - Date.now()
    return delta > 0 ? delta : undefined
  }
  return undefined
}

/**
 * Exchanges a stored refresh token for a new access token. Never sends the
 * refresh token, client secret, or the resulting access token to the
 * frontend — this function's result is consumed only by
 * `zohoTokenManager.ts` on the server.
 */
export async function refreshZohoAccessToken(
  env: AppEnv,
  current: ZohoTokenRecord,
): Promise<ZohoRefreshOutcome> {
  if (!current.refreshToken) {
    return {
      ok: false,
      permanent: true,
      code: 'missing_refresh_token',
      message: 'No refresh token is available for this session.',
    }
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: current.refreshToken,
    client_id: env.zoho.clientId,
    client_secret: env.zoho.clientSecret,
  })

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(env.zoho.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        permanent: false,
        code: 'timeout',
        message: "Timed out contacting Zoho's token endpoint.",
      }
    }
    return {
      ok: false,
      permanent: false,
      code: 'network_error',
      message: "Network error contacting Zoho's token endpoint.",
    }
  } finally {
    clearTimeout(timeout)
  }

  const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'))

  let payload: RawTokenResponse | null
  try {
    payload = (await response.json()) as RawTokenResponse
  } catch {
    payload = null
  }

  // A plain HTTP 429 is treated as rate-limiting regardless of body
  // content, in addition to Zoho's documented "Access Denied" error body.
  if (response.status === 429) {
    return {
      ok: false,
      permanent: false,
      code: 'rate_limited',
      message: 'Zoho temporarily rate-limited token refresh requests. Try again shortly.',
      httpStatus: response.status,
      retryAfterMs,
    }
  }

  if (payload === null) {
    return {
      ok: false,
      permanent: false,
      code: 'malformed_response',
      message: "Zoho's token endpoint returned a malformed response.",
      httpStatus: response.status,
    }
  }

  if (typeof payload.error === 'string') {
    if (payload.error === 'invalid_code') {
      return {
        ok: false,
        permanent: true,
        code: 'invalid_refresh_token',
        message: 'The stored refresh token is invalid or has been revoked. Reconnect to Zoho Books.',
        httpStatus: response.status,
      }
    }
    if (payload.error === 'invalid_client') {
      return {
        ok: false,
        permanent: true,
        code: 'invalid_client_config',
        message: 'The configured Zoho Client ID/Secret were rejected by Zoho.',
        httpStatus: response.status,
      }
    }
    if (payload.error.toLowerCase().includes('access denied')) {
      return {
        ok: false,
        permanent: false,
        code: 'rate_limited',
        message: 'Zoho temporarily rate-limited token refresh requests. Try again shortly.',
        httpStatus: response.status,
        retryAfterMs,
      }
    }
    return {
      ok: false,
      permanent: false,
      code: 'http_error',
      message: 'Zoho rejected the refresh request with an unrecognized error.',
      httpStatus: response.status,
    }
  }

  if (!response.ok) {
    return {
      ok: false,
      permanent: false,
      code: 'http_error',
      message: `Zoho's token endpoint returned HTTP ${response.status}.`,
      httpStatus: response.status,
      retryAfterMs,
    }
  }

  if (typeof payload.access_token !== 'string' || payload.access_token.length === 0) {
    return {
      ok: false,
      permanent: false,
      code: 'malformed_response',
      message: "Zoho's refresh response did not include an access token.",
    }
  }

  if (
    payload.token_type !== undefined &&
    (typeof payload.token_type !== 'string' || payload.token_type.toLowerCase() !== 'bearer')
  ) {
    return {
      ok: false,
      permanent: false,
      code: 'malformed_response',
      message: "Zoho's refresh response reported an unexpected token type.",
    }
  }

  const expiresInSeconds =
    typeof payload.expires_in === 'number' &&
    Number.isFinite(payload.expires_in) &&
    payload.expires_in > 0
      ? payload.expires_in
      : null
  if (expiresInSeconds === null) {
    return {
      ok: false,
      permanent: false,
      code: 'malformed_response',
      message: "Zoho's refresh response did not include a valid expiration.",
    }
  }

  let apiDomain = current.apiDomain
  if (typeof payload.api_domain === 'string' && payload.api_domain.length > 0) {
    if (!isTrustedZohoApiDomain(payload.api_domain)) {
      return {
        ok: false,
        permanent: false,
        code: 'untrusted_domain',
        message: "Zoho's refresh response reported an untrusted API domain.",
      }
    }
    apiDomain = payload.api_domain
  }

  // Zoho's docs do not confirm a refresh grant always returns a new refresh
  // token; preserve the existing one whenever a new one isn't present.
  const refreshToken =
    typeof payload.refresh_token === 'string' && payload.refresh_token.length > 0
      ? payload.refresh_token
      : current.refreshToken

  return {
    ok: true,
    tokens: {
      accessToken: payload.access_token,
      refreshToken,
      apiDomain,
      accessTokenExpiresAt: Date.now() + expiresInSeconds * 1000,
    },
  }
}
