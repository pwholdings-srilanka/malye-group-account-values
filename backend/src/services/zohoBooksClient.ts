import { isTrustedZohoApiDomain } from './zohoOAuthClient.js'
import type { ZohoTokenManager } from './zohoTokenManager.js'

/**
 * The only Zoho Books path prefixes this client will ever request. This
 * is what keeps `zohoBooksGet` from being usable as an unrestricted
 * upstream proxy: callers pass a path, but it must start with one of
 * these, and the host is always the session's own trusted `api_domain`
 * (never an arbitrary caller-supplied host).
 */
const ALLOWED_PATH_PREFIXES = ['/books/v3/organizations', '/books/v3/chartofaccounts']

const REQUEST_TIMEOUT_MS = 15_000
const MAX_RATE_LIMIT_RETRIES = 2
const DEFAULT_RATE_LIMIT_BACKOFF_MS = 2_000

export type ZohoBooksErrorKind =
  | 'no_session'
  | 'auth_failed'
  | 'permission_denied'
  | 'rate_limited'
  | 'upstream_error'
  | 'network_error'
  | 'timeout'
  | 'untrusted_domain'
  | 'malformed_response'
  | 'invalid_path'

/**
 * A structured, safe-to-surface error from a Zoho Books API call. The
 * `message` is always a safe, non-sensitive description — it never
 * includes the Authorization header, a token, or a raw unredacted
 * upstream body (only a short, documented `code`/`message` pair from
 * Zoho's own JSON contract, which does not carry credentials).
 */
export class ZohoBooksApiError extends Error {
  readonly kind: ZohoBooksErrorKind
  readonly httpStatus?: number

  constructor(kind: ZohoBooksErrorKind, message: string, httpStatus?: number) {
    super(message)
    this.name = 'ZohoBooksApiError'
    this.kind = kind
    this.httpStatus = httpStatus
  }
}

function isAllowedPath(path: string): boolean {
  return ALLOWED_PATH_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`),
  )
}

interface RawZohoResponse {
  code?: unknown
  message?: unknown
  [key: string]: unknown
}

async function performGet(
  apiDomain: string,
  path: string,
  accessToken: string,
  signal: AbortSignal | undefined,
): Promise<{ status: number; payload: RawZohoResponse | null; retryAfterMs?: number }> {
  const url = new URL(path, apiDomain)

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const onCallerAbort = () => controller.abort()
  signal?.addEventListener('abort', onCallerAbort)

  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
      redirect: 'error', // never silently follow a redirect carrying the Authorization header
      signal: controller.signal,
    })
  } catch (err) {
    if (signal?.aborted) {
      const abortErr = new DOMException('Aborted', 'AbortError')
      throw abortErr
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ZohoBooksApiError('timeout', 'Timed out contacting the Zoho Books API.')
    }
    throw new ZohoBooksApiError('network_error', 'Network error contacting the Zoho Books API.')
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onCallerAbort)
  }

  const retryAfterHeader = response.headers.get('retry-after')
  let retryAfterMs: number | undefined
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader)
    if (Number.isFinite(seconds) && seconds >= 0) retryAfterMs = seconds * 1000
  }

  let payload: RawZohoResponse | null = null
  try {
    payload = (await response.json()) as RawZohoResponse
  } catch {
    payload = null
  }

  return { status: response.status, payload, retryAfterMs }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface ZohoBooksGetOptions {
  signal?: AbortSignal
  /** Test/internal hook; defaults to a real timer-based sleep. */
  wait?: (ms: number) => Promise<void>
}

/**
 * Performs an authenticated, read-only GET against the Zoho Books API for
 * the given session. Resolves the access token and trusted API domain via
 * `ZohoTokenManager`; never accepts a token or domain from the caller.
 *
 * Recovery behavior (bounded, not a loop):
 * - On HTTP 401 despite a locally-valid token, first checks whether a
 *   concurrent request already renewed this session's token in the
 *   meantime (a delayed 401 for an already-superseded token); if so, it
 *   reuses that newer token instead of forcing a redundant Zoho refresh
 *   call. Otherwise it calls `tokenManager.forceRenew` exactly once and
 *   replays the request exactly once with the new token. A second 401 is
 *   reported as an auth failure.
 * - On HTTP 429 (or a `Retry-After` header), retries up to
 *   `MAX_RATE_LIMIT_RETRIES` times with the documented backoff.
 * - HTTP 403 is never treated as a token problem — it is reported as
 *   `permission_denied` immediately, no retry.
 */
export async function zohoBooksGet<T>(
  tokenManager: ZohoTokenManager,
  sessionId: string,
  path: string,
  options: ZohoBooksGetOptions = {},
): Promise<T> {
  if (!isAllowedPath(path)) {
    throw new ZohoBooksApiError('invalid_path', 'Requested an unsupported Zoho Books API path.')
  }

  const wait = options.wait ?? sleep

  const tokenResult = await tokenManager.getValidAccessToken(sessionId)
  if (!tokenResult.ok) {
    throw new ZohoBooksApiError(
      tokenResult.code === 'no_session' || tokenResult.code === 'not_connected'
        ? 'no_session'
        : 'auth_failed',
      tokenResult.message,
    )
  }

  if (!isTrustedZohoApiDomain(tokenResult.apiDomain)) {
    throw new ZohoBooksApiError(
      'untrusted_domain',
      'The session reported an untrusted Zoho API domain.',
    )
  }

  let accessToken = tokenResult.accessToken
  const apiDomain = tokenResult.apiDomain
  let attemptedForcedRenewal = false
  let rateLimitRetries = 0

  for (;;) {
    const { status, payload, retryAfterMs } = await performGet(
      apiDomain,
      path,
      accessToken,
      options.signal,
    )

    if (status === 401 && !attemptedForcedRenewal) {
      attemptedForcedRenewal = true

      // A concurrent request may have already renewed this session's token
      // while this request was in flight; this 401 may just be a delayed
      // rejection of that now-superseded token. Reuse the newer one rather
      // than forcing another Zoho refresh call.
      const currentToken = tokenManager.peekAccessToken(sessionId)
      if (currentToken && currentToken !== accessToken) {
        accessToken = currentToken
        continue
      }

      const renewed = await tokenManager.forceRenew(sessionId)
      if (!renewed.ok) {
        throw new ZohoBooksApiError('auth_failed', renewed.message, status)
      }
      accessToken = renewed.accessToken
      continue
    }

    if (status === 401) {
      throw new ZohoBooksApiError(
        'auth_failed',
        'Zoho Books rejected the access token even after renewal.',
        status,
      )
    }

    if (status === 403) {
      throw new ZohoBooksApiError(
        'permission_denied',
        'Zoho Books denied access to this resource for the connected account.',
        status,
      )
    }

    if (status === 429 && rateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
      rateLimitRetries += 1
      await wait(retryAfterMs ?? DEFAULT_RATE_LIMIT_BACKOFF_MS)
      continue
    }

    if (status === 429) {
      throw new ZohoBooksApiError(
        'rate_limited',
        'Zoho Books rate-limited this request and the bounded retry budget was exhausted.',
        status,
      )
    }

    if (payload === null) {
      throw new ZohoBooksApiError(
        'malformed_response',
        'Zoho Books returned a malformed (non-JSON) response.',
        status,
      )
    }

    // Zoho's documented contract: `code: 0` means success even on HTTP 200;
    // a non-zero code is an application-level error that can still arrive
    // with HTTP 200, so it must be checked independently of the status.
    if (typeof payload.code === 'number' && payload.code !== 0) {
      throw new ZohoBooksApiError(
        'upstream_error',
        typeof payload.message === 'string'
          ? `Zoho Books reported an error: ${payload.message}`
          : 'Zoho Books reported an unspecified error.',
        status,
      )
    }

    if (!(status >= 200 && status < 300)) {
      throw new ZohoBooksApiError(
        'upstream_error',
        `Zoho Books returned HTTP ${status}.`,
        status,
      )
    }

    return payload as T
  }
}
