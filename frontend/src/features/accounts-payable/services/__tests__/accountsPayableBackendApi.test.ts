import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AccountsPayableApiError,
  BackendAccountsPayableService,
  fetchAccountsPayableReport,
} from '../accountsPayableBackendApi'

function validBackendReport(overrides: Record<string, unknown> = {}) {
  return {
    accountName: 'Accounts Payable',
    balanceSource: 'zoho_chart_of_accounts_closing_balance',
    reportingCurrency: 'LKR',
    organizations: [
      {
        organizationId: 'org-1',
        organizationName: 'Asiana Mart Pvt Ltd',
        currency: 'LKR',
        lastUpdated: '2026-01-01T00:00:00.000Z',
        accountId: 'acc-1',
        accountName: 'Accounts Payable',
        balance: 609693.16,
        status: 'success',
      },
    ],
    summary: {
      total: 609693.16,
      reportingCurrency: 'LKR',
      hasCurrencyMismatch: false,
      currenciesFound: ['LKR'],
      totalOrganizations: 1,
      successfulCount: 1,
      failedCount: 0,
      unavailableCount: 0,
      missingBalanceCount: 0,
      isComplete: true,
    },
    generatedAt: '2026-01-01T00:00:00.000Z',
    isComplete: true,
    warnings: [],
    ...overrides,
  }
}

function successResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ success: true, data }), { status })
}

function failureResponse(code: string, message: string, status: number): Response {
  return new Response(JSON.stringify({ success: false, error: { code, message } }), { status })
}

describe('fetchAccountsPayableReport', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('parses a valid success envelope and maps it to the frontend report shape, with credentials included', async () => {
    const fetchMock = vi.fn().mockResolvedValue(successResponse(validBackendReport()))
    vi.stubGlobal('fetch', fetchMock)

    const report = await fetchAccountsPayableReport()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/accounts-payable/report',
      expect.objectContaining({ credentials: 'include' }),
    )
    expect(report.accountName).toBe('Accounts Payable')
    expect(report.organizations).toHaveLength(1)
    expect(report.organizations[0].organizationId).toBe('org-1')
    expect(report.organizations[0].balance).toBe(609693.16)
    expect(report.summary.total).toBe(609693.16)
    expect(report.isComplete).toBe(true)
    expect(report.warnings).toEqual([])
  })

  it('maps a null accountId/accountName (unavailable organization) to safe empty-string/default values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        successResponse(
          validBackendReport({
            organizations: [
              {
                organizationId: 'org-2',
                organizationName: 'Org 2',
                currency: 'LKR',
                lastUpdated: '2026-01-01T00:00:00.000Z',
                accountId: null,
                accountName: null,
                balance: null,
                status: 'unavailable',
                errorMessage: 'Account not found.',
              },
            ],
          }),
        ),
      ),
    )

    const report = await fetchAccountsPayableReport()
    expect(report.organizations[0].accountId).toBe('')
    expect(report.organizations[0].accountName).toBe('Accounts Payable')
    expect(report.organizations[0].balance).toBeNull()
    expect(report.organizations[0].status).toBe('unavailable')
    expect(report.organizations[0].errorMessage).toBe('Account not found.')
  })

  it('throws AccountsPayableApiError with kind "validation" on a malformed report (missing required fields)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(successResponse({ accountName: 'Accounts Payable' })),
    )

    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({
      name: 'AccountsPayableApiError',
      kind: 'validation',
    })
  })

  it('throws AccountsPayableApiError with kind "validation" on a non-JSON (malformed) response body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json', { status: 200 })))
    await expect(fetchAccountsPayableReport()).rejects.toThrow(AccountsPayableApiError)
  })

  it('classifies a 401 response as kind "auth", preserving the backend error code/message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(failureResponse('not_authenticated', 'No authenticated Zoho Books session.', 401)),
    )

    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({
      name: 'AccountsPayableApiError',
      kind: 'auth',
      status: 401,
      code: 'not_authenticated',
      message: 'No authenticated Zoho Books session.',
    })
  })

  it('classifies a 403 response as kind "auth"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(failureResponse('permission_denied', 'Access denied.', 403)),
    )
    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({ kind: 'auth', status: 403 })
  })

  it('classifies a 503 response as kind "temporary" (transient upstream failure)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(failureResponse('zoho_unreachable', 'Temporarily unreachable.', 503)),
    )
    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({ kind: 'temporary', status: 503 })
  })

  it('classifies a 429 response as kind "temporary"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(failureResponse('rate_limited', 'Rate limited.', 429)),
    )
    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({ kind: 'temporary', status: 429 })
  })

  it('classifies a 400 response as kind "validation" (e.g. historical_date_range_unsupported)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        failureResponse('historical_date_range_unsupported', 'Historical date ranges are not supported.', 400),
      ),
    )
    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({ kind: 'validation', status: 400 })
  })

  it('classifies a generic network failure (fetch throws) as kind "network", never a validation/auth error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({ kind: 'network', status: null })
  })

  it('propagates an AbortError rather than wrapping it as a backend API error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')))
    await expect(fetchAccountsPayableReport()).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('forwards the caller-supplied AbortSignal to fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue(successResponse(validBackendReport()))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()

    await fetchAccountsPayableReport(controller.signal)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/accounts-payable/report',
      expect.objectContaining({ signal: controller.signal }),
    )
  })

  it('never produces a fabricated/mock report on any failure path — every failure throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('anything')))
    await expect(fetchAccountsPayableReport()).rejects.toBeInstanceOf(Error)
  })
})

describe('BackendAccountsPayableService', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('implements AccountsPayableService by delegating to fetchAccountsPayableReport', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(successResponse(validBackendReport())))
    const service = new BackendAccountsPayableService()
    const report = await service.getConsolidatedReport()
    expect(report.accountName).toBe('Accounts Payable')
  })

  it('ignores GetConsolidatedReportOptions (no client-selectable balance source)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(successResponse(validBackendReport()))
    vi.stubGlobal('fetch', fetchMock)
    const service = new BackendAccountsPayableService()

    await service.getConsolidatedReport(undefined, { fetchBalances: false })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
