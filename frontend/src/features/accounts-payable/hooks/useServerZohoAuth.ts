import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import {
  clearCallbackErrorFromUrl,
  describeRenewalErrorCode,
  disconnectZohoServerAuth,
  fetchZohoServerAuthStatus,
  navigateToZohoServerConnect,
  readCallbackErrorFromUrl,
  type ZohoServerAuthStatus,
} from '../services/zohoServerAuthApi'
import type { ZohoAuthStatus } from '../types/zoho.types'
import { accountsPayableKeys } from './useAccountsPayableReport'

const STATUS_QUERY_KEY = ['zoho-server-auth-status'] as const

/** Never poll more often than this, even right after a temporary failure. */
const MIN_REVALIDATION_INTERVAL_MS = 30_000
/** Never schedule a revalidation further out than this. */
const MAX_REVALIDATION_INTERVAL_MS = 30 * 60_000
/** Matches the backend's own proactive renewal threshold (Phase 9.3). */
const RENEWAL_THRESHOLD_MS = 300_000

export interface UseServerZohoAuthResult {
  status: ZohoAuthStatus
  errorMessage: string | null
  isConnected: boolean
  connect: () => void
  disconnect: () => void
}

/**
 * Bounded, expiry-aware revalidation: schedules the next status check
 * close to when the backend would next need to renew the access token,
 * clamped to [30s, 30min]. This is not polling on a fixed short interval —
 * it is a single, aimed check timed around the token's own lifecycle.
 */
function computeRefetchIntervalMs(data: ZohoServerAuthStatus | undefined): number | false {
  if (!data?.connected || !data.accessTokenExpiresAt) return false
  const msUntilRenewalDue = new Date(data.accessTokenExpiresAt).getTime() - RENEWAL_THRESHOLD_MS - Date.now()
  return Math.min(
    MAX_REVALIDATION_INTERVAL_MS,
    Math.max(MIN_REVALIDATION_INTERVAL_MS, msUntilRenewalDue),
  )
}

/**
 * Server-based Zoho OAuth auth state (Phase 9.2/9.3). The frontend holds
 * no token here: `connect` is a top-level navigation to the backend, and
 * status/disconnect are plain cookie-authenticated requests to it. Access
 * token renewal happens entirely on the backend (`zohoTokenManager.ts`);
 * this hook only reflects the resulting status. The previous Client-based,
 * direct browser-to-Zoho OAuth flow this superseded was removed in
 * Phase 9.3.1 after confirming it was no longer reachable from the active
 * render tree.
 */
export function useServerZohoAuth(): UseServerZohoAuthResult {
  const queryClient = useQueryClient()
  const [callbackError, setCallbackError] = useState<string | null>(() =>
    readCallbackErrorFromUrl(),
  )

  useEffect(() => {
    clearCallbackErrorFromUrl()
  }, [])

  const statusQuery = useQuery({
    queryKey: STATUS_QUERY_KEY,
    queryFn: ({ signal }) => fetchZohoServerAuthStatus(signal),
    refetchOnWindowFocus: true,
    refetchInterval: ({ state }) => computeRefetchIntervalMs(state.data),
    retry: false,
  })

  const connect = useCallback(() => {
    setCallbackError(null)
    navigateToZohoServerConnect()
  }, [])

  const disconnect = useCallback(() => {
    // Cancel any in-flight report request and drop its cached result
    // immediately — before the backend disconnect call even resolves — so
    // a response that was already in flight cannot resurrect previously
    // authenticated financial data on screen after disconnecting.
    void queryClient.cancelQueries({ queryKey: accountsPayableKeys.all })
    queryClient.removeQueries({ queryKey: accountsPayableKeys.all })

    void disconnectZohoServerAuth().finally(() => {
      // Reset (not just invalidate) so any request that was already in
      // flight when disconnect was clicked cannot resurrect the connected
      // state by resolving afterward with stale cached data; this also
      // forces a fresh fetch against the now-cleared backend session.
      void queryClient.resetQueries({ queryKey: STATUS_QUERY_KEY })
      // Re-applied after the backend call settles in case a report
      // request raced in between and repopulated the cache.
      void queryClient.cancelQueries({ queryKey: accountsPayableKeys.all })
      queryClient.removeQueries({ queryKey: accountsPayableKeys.all })
    })
  }, [queryClient])

  let status: ZohoAuthStatus
  let errorMessage: string | null = null

  if (statusQuery.isError) {
    status = 'error'
    errorMessage =
      statusQuery.error instanceof Error
        ? statusQuery.error.message
        : 'Unable to reach the backend authentication service.'
  } else if (statusQuery.isPending) {
    status = 'connecting'
  } else if (statusQuery.data.connected) {
    status = 'connected'
  } else if (statusQuery.data.reconnectRequired) {
    status = 'reconnect-required'
    errorMessage =
      describeRenewalErrorCode(statusQuery.data.renewalErrorCode) ??
      'The Zoho Books session has expired. Please reconnect.'
  } else if (statusQuery.data.renewalStatus === 'failed_temporary') {
    // Not connected right now, but not permanently broken either: the
    // backend is retrying under its own cooldown. Do not ask the user to
    // reconnect for a transient failure.
    status = 'renewing'
    errorMessage = describeRenewalErrorCode(statusQuery.data.renewalErrorCode)
  } else if (callbackError) {
    status = 'error'
    errorMessage = callbackError
  } else {
    status = 'disconnected'
  }

  return {
    status,
    errorMessage,
    isConnected: status === 'connected',
    connect,
    disconnect,
  }
}
