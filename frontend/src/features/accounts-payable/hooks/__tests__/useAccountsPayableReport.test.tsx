import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { AccountsPayableService, ConsolidatedAccountsPayableReport } from '../../types'
import {
  accountsPayableKeys,
  shouldRetryAccountsPayableQuery,
  useAccountsPayableReport,
} from '../useAccountsPayableReport'

function makeReport(): ConsolidatedAccountsPayableReport {
  return {
    accountName: 'Accounts Payable',
    reportingCurrency: 'LKR',
    organizations: [],
    summary: {
      total: null,
      reportingCurrency: null,
      hasCurrencyMismatch: false,
      currenciesFound: [],
      totalOrganizations: 0,
      successfulCount: 0,
      failedCount: 0,
      unavailableCount: 0,
      missingBalanceCount: 0,
      isComplete: false,
    },
    generatedAt: '2026-01-01T00:00:00.000Z',
    isComplete: false,
    warnings: [],
  }
}

function wrapperFor(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('shouldRetryAccountsPayableQuery', () => {
  it('does not retry after the first failure', () => {
    expect(shouldRetryAccountsPayableQuery(1, new Error('x'))).toBe(false)
  })

  it('does not retry an AbortError', () => {
    expect(
      shouldRetryAccountsPayableQuery(
        0,
        new DOMException('aborted', 'AbortError'),
      ),
    ).toBe(false)
  })

  it('does not retry a 401/403 authorization failure', () => {
    expect(
      shouldRetryAccountsPayableQuery(0, { status: 401 }),
    ).toBe(false)
    expect(
      shouldRetryAccountsPayableQuery(0, { status: 403 }),
    ).toBe(false)
  })

  it('does not retry a permanent 400 error', () => {
    expect(shouldRetryAccountsPayableQuery(0, { status: 400 })).toBe(false)
  })

  it('retries a transient 503 or 429 error once', () => {
    expect(shouldRetryAccountsPayableQuery(0, { status: 503 })).toBe(true)
    expect(shouldRetryAccountsPayableQuery(0, { status: 429 })).toBe(true)
  })

  it('retries an error with no known HTTP status', () => {
    expect(shouldRetryAccountsPayableQuery(0, new TypeError('network'))).toBe(
      true,
    )
  })
})

function makeService(impl: AccountsPayableService['getConsolidatedReport']): AccountsPayableService {
  return { getConsolidatedReport: impl }
}

describe('useAccountsPayableReport', () => {
  it('does not fetch while disabled (e.g. disconnected)', async () => {
    const getConsolidatedReport = vi.fn().mockResolvedValue(makeReport())
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    const { result } = renderHook(
      () => useAccountsPayableReport({ service: makeService(getConsolidatedReport), enabled: false }),
      { wrapper: wrapperFor(queryClient) },
    )

    expect(result.current.isPending).toBe(true)
    expect(getConsolidatedReport).not.toHaveBeenCalled()
  })

  it('fetches through the injected service once enabled, forwarding the AbortSignal', async () => {
    const report = makeReport()
    const getConsolidatedReport = vi.fn().mockResolvedValue(report)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    const { result } = renderHook(
      () => useAccountsPayableReport({ service: makeService(getConsolidatedReport), enabled: true }),
      { wrapper: wrapperFor(queryClient) },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(report)
    expect(getConsolidatedReport).toHaveBeenCalledWith(expect.any(AbortSignal))
  })

  it('does not duplicate in-flight requests for the same query key', async () => {
    let callCount = 0
    const getConsolidatedReport = vi.fn().mockImplementation(async () => {
      callCount += 1
      return makeReport()
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const service = makeService(getConsolidatedReport)

    const first = renderHook(() => useAccountsPayableReport({ service, enabled: true }), {
      wrapper: wrapperFor(queryClient),
    })
    const second = renderHook(() => useAccountsPayableReport({ service, enabled: true }), {
      wrapper: wrapperFor(queryClient),
    })

    await waitFor(() => expect(first.result.current.isSuccess).toBe(true))
    await waitFor(() => expect(second.result.current.isSuccess).toBe(true))
    expect(callCount).toBe(1)
  })

  it('preserves the last successful report when a background refresh fails', async () => {
    const report = makeReport()
    const getConsolidatedReport = vi
      .fn()
      .mockResolvedValueOnce(report)
      .mockRejectedValue(new Error('temporary upstream failure'))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    const { result } = renderHook(
      () => useAccountsPayableReport({ service: makeService(getConsolidatedReport), enabled: true }),
      { wrapper: wrapperFor(queryClient) },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    await result.current.refetch()

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toEqual(report)
  })

  it('uses the shared query key so the hook composes with manual cache clearing (e.g. on disconnect)', () => {
    expect(accountsPayableKeys.consolidatedReport()).toEqual([
      'accounts-payable',
      'consolidated-report',
    ])
  })
})
