import { useQuery } from '@tanstack/react-query'
import { accountsPayableService } from '../services'
import {
  DEFAULT_DATA_SYNC_SETTINGS,
  type AccountsPayableService,
  type ConsolidatedAccountsPayableReport,
  type DataSyncSettings,
} from '../types'
import { getRefetchIntervalMs } from '../utils/dataSyncSettings'

const FIVE_MINUTES_MS = 1000 * 60 * 5
const TEN_MINUTES_MS = 1000 * 60 * 10

/**
 * Reusable query keys for Accounts Payable queries.
 */
export const accountsPayableKeys = {
  all: ['accounts-payable'] as const,
  consolidatedReport: () =>
    [...accountsPayableKeys.all, 'consolidated-report'] as const,
}

interface HttpStatusLikeError {
  status?: unknown
}

function getHttpStatus(error: unknown): number | null {
  if (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as HttpStatusLikeError).status === 'number'
  ) {
    return (error as HttpStatusLikeError).status as number
  }
  return null
}

/**
 * Allows up to 1 retry for transient errors while skipping retries for
 * aborted requests, authorization failures (401/403), and permanent 4xx errors.
 */
export function shouldRetryAccountsPayableQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (failureCount >= 1) {
    return false
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return false
  }

  const status = getHttpStatus(error)
  if (status !== null) {
    const isTransientHttpStatus =
      status === 408 || status === 429 || status >= 500
    return isTransientHttpStatus
  }

  return true
}

export interface UseAccountsPayableReportOptions {
  syncSettings?: DataSyncSettings
  service?: AccountsPayableService
  /**
   * Gates the query. Should reflect a valid, non-expired Zoho OAuth
   * session; the query never runs while disconnected or expired, so
   * automatic/manual fetching is always paused outside an active session.
   */
  enabled?: boolean
}

/**
 * Fetches and caches the consolidated Accounts Payable report via TanStack Query.
 * Depends only on the `AccountsPayableService` interface so mock and Zoho API
 * implementations are interchangeable.
 * Supports configurable automatic polling (`refetchInterval`) and manual `refetch`.
 */
export function useAccountsPayableReport(
  options: UseAccountsPayableReportOptions = {},
) {
  const {
    syncSettings = DEFAULT_DATA_SYNC_SETTINGS,
    service = accountsPayableService,
    enabled = true,
  } = options

  return useQuery<ConsolidatedAccountsPayableReport, Error>({
    queryKey: accountsPayableKeys.consolidatedReport(),
    queryFn: ({ signal }) => service.getConsolidatedReport(signal),
    enabled,
    staleTime: FIVE_MINUTES_MS,
    gcTime: TEN_MINUTES_MS,
    retry: shouldRetryAccountsPayableQuery,
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    refetchInterval: enabled ? getRefetchIntervalMs(syncSettings) : false,
    refetchIntervalInBackground: false,
  })
}
