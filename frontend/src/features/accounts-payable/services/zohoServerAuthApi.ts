/**
 * Thin client for the backend's Server-based Zoho OAuth session endpoints
 * (Phase 9.2/9.3). The frontend never sees a Zoho access/refresh token
 * here — only this safe status metadata. All requests include the session
 * cookie (`credentials: 'include'`); none carry a Client Secret or token.
 */

export type ZohoRenewalStatus = 'idle' | 'renewed' | 'failed_temporary' | 'failed_permanent'

export interface ZohoServerAuthStatus {
  connected: boolean
  provider: string
  accessTokenExpiresAt: string | null
  autoRenewalAvailable: boolean
  renewalStatus: ZohoRenewalStatus
  lastSuccessfulRenewalAt: string | null
  reconnectRequired: boolean
  renewalErrorCode: string | null
}

interface ApiSuccess<T> {
  success: true
  data: T
}

interface ApiFailure {
  success: false
  error: { code: string; message: string }
}

async function parseApiResponse<T>(response: Response): Promise<T> {
  let body: ApiSuccess<T> | ApiFailure
  try {
    body = (await response.json()) as ApiSuccess<T> | ApiFailure
  } catch {
    throw new Error('The backend returned a malformed response.')
  }

  if (!body.success) {
    throw new Error(body.error.message)
  }
  return body.data
}

export async function fetchZohoServerAuthStatus(
  signal?: AbortSignal,
): Promise<ZohoServerAuthStatus> {
  const response = await fetch('/api/auth/zoho/status', {
    credentials: 'include',
    signal,
  })
  return parseApiResponse<ZohoServerAuthStatus>(response)
}

export async function disconnectZohoServerAuth(): Promise<void> {
  const response = await fetch('/api/auth/zoho/disconnect', {
    method: 'POST',
    credentials: 'include',
  })
  await parseApiResponse<{ disconnected: boolean; zohoRevoked: boolean }>(response)
}

/**
 * Starts the Server-based OAuth flow with a full top-level browser
 * navigation (not a `fetch`) — the backend responds with a redirect to
 * Zoho's authorization page, which only works as a real page navigation.
 */
export function navigateToZohoServerConnect(): void {
  window.location.assign('/api/auth/zoho/connect')
}

export const ZOHO_AUTH_ERROR_QUERY_PARAM = 'zohoAuthError'

const CALLBACK_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Authorization was denied in Zoho Books.',
  invalid_state: 'The authorization request expired or was invalid. Please try again.',
  missing_code: 'Zoho did not return an authorization code. Please try again.',
  zoho_not_configured:
    'The Server-based Zoho OAuth application is not yet configured on the backend.',
  token_exchange_failed: 'Zoho rejected the authorization code. Please try again.',
  session_missing: 'No session was found for this browser. Please try again.',
}

const RENEWAL_ERROR_MESSAGES: Record<string, string> = {
  invalid_refresh_token: 'Your Zoho Books session has expired. Please reconnect.',
  invalid_client_config: 'The Zoho Books connection is misconfigured. Please contact an administrator.',
  missing_refresh_token: 'Automatic renewal is unavailable for this session. Please reconnect.',
  cooldown_active: 'Temporarily unable to refresh the Zoho Books session. Retrying shortly.',
  rate_limited: 'Zoho Books temporarily rate-limited renewal. Retrying shortly.',
  network_error: 'Temporarily unable to reach Zoho Books. Retrying shortly.',
  timeout: 'Temporarily unable to reach Zoho Books. Retrying shortly.',
  http_error: 'Temporarily unable to refresh the Zoho Books session. Retrying shortly.',
  malformed_response: 'Temporarily unable to refresh the Zoho Books session. Retrying shortly.',
  untrusted_domain: 'Temporarily unable to refresh the Zoho Books session. Retrying shortly.',
}

export function describeRenewalErrorCode(code: string | null): string | null {
  if (!code) return null
  return RENEWAL_ERROR_MESSAGES[code] ?? 'Temporarily unable to refresh the Zoho Books session.'
}

export function readCallbackErrorFromUrl(): string | null {
  const code = new URLSearchParams(window.location.search).get(ZOHO_AUTH_ERROR_QUERY_PARAM)
  if (!code) return null
  return CALLBACK_ERROR_MESSAGES[code] ?? 'Authentication with Zoho Books failed.'
}

/** Removes the error query param from the URL without a page reload. */
export function clearCallbackErrorFromUrl(): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(ZOHO_AUTH_ERROR_QUERY_PARAM)) return
  url.searchParams.delete(ZOHO_AUTH_ERROR_QUERY_PARAM)
  window.history.replaceState(null, '', url.toString())
}
