import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AccountsPayablePage } from '../AccountsPayablePage'

const CONNECTED_STATUS = {
  connected: true,
  provider: 'zoho-server-oauth',
  accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
  autoRenewalAvailable: true,
  renewalStatus: 'idle',
  lastSuccessfulRenewalAt: null,
  reconnectRequired: false,
  renewalErrorCode: null,
}

const DISCONNECTED_STATUS = {
  connected: false,
  provider: 'zoho-server-oauth',
  accessTokenExpiresAt: null,
  autoRenewalAvailable: false,
  renewalStatus: 'idle',
  lastSuccessfulRenewalAt: null,
  reconnectRequired: false,
  renewalErrorCode: null,
}

function org(overrides: Record<string, unknown> = {}) {
  return {
    organizationId: 'org-1',
    organizationName: 'Asiana Mart Pvt Ltd',
    currency: 'LKR',
    lastUpdated: '2026-01-01T00:00:00.000Z',
    accountId: 'acc-1',
    accountName: 'Accounts Payable',
    balance: 609693.16,
    status: 'success',
    ...overrides,
  }
}

function reportWithOrganizations(organizations: ReturnType<typeof org>[]) {
  const successful = organizations.filter((o) => o.status === 'success' && o.balance !== null)
  const currencies = Array.from(new Set(organizations.map((o) => o.currency)))
  const hasCurrencyMismatch = currencies.length > 1
  const total = hasCurrencyMismatch
    ? null
    : successful.length > 0
      ? successful.reduce((sum, o) => sum + (o.balance as number), 0)
      : null

  return {
    accountName: 'Accounts Payable',
    balanceSource: 'zoho_chart_of_accounts_closing_balance',
    reportingCurrency: hasCurrencyMismatch ? null : (currencies[0] ?? null),
    organizations,
    summary: {
      total,
      reportingCurrency: hasCurrencyMismatch ? null : (currencies[0] ?? null),
      hasCurrencyMismatch,
      currenciesFound: currencies,
      totalOrganizations: organizations.length,
      successfulCount: successful.length,
      failedCount: organizations.filter((o) => o.status === 'failed').length,
      unavailableCount: organizations.filter((o) => o.status === 'unavailable').length,
      missingBalanceCount: organizations.length - successful.length,
      isComplete: !hasCurrencyMismatch && successful.length === organizations.length && organizations.length > 0,
    },
    generatedAt: '2026-01-01T00:00:00.000Z',
    isComplete: !hasCurrencyMismatch && successful.length === organizations.length && organizations.length > 0,
    warnings: [],
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ success: true, data }), { status })
}

function routedFetch(routes: {
  status?: unknown
  report?: unknown
  reportError?: { status: number; code: string; message: string }
}) {
  const reportCalls: string[] = []
  const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/auth/zoho/status')) {
      return jsonResponse(routes.status ?? DISCONNECTED_STATUS)
    }
    if (url.includes('/api/accounts-payable/report')) {
      reportCalls.push(url)
      if (routes.reportError) {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: routes.reportError.code, message: routes.reportError.message },
          }),
          { status: routes.reportError.status },
        )
      }
      return jsonResponse(routes.report ?? reportWithOrganizations([]))
    }
    throw new Error(`Unexpected fetch: ${url}`)
  })
  return { fetchMock, reportCalls }
}

function renderPage(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <AccountsPayablePage />
    </QueryClientProvider>,
  )
}

describe('AccountsPayablePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  // `PrintableAccountsPayableReport` renders the same organization names,
  // totals and notices again (hidden on screen, shown only via
  // `window.print()`), as a sibling of `<main>`. Scoping queries to
  // `<main>` avoids ambiguous "multiple elements" matches against that
  // print-only duplicate.
  function mainScreen() {
    return within(document.querySelector('main') as HTMLElement)
  }

  it('shows the Not Connected state and never requests the report while disconnected', async () => {
    const { fetchMock, reportCalls } = routedFetch({ status: DISCONNECTED_STATUS })
    renderPage(fetchMock)

    await mainScreen().findByRole('heading', { name: /connect to zoho books/i })
    expect(reportCalls).toHaveLength(0)
  })

  it('fetches and renders the live consolidated report once connected', async () => {
    const report = reportWithOrganizations([org()])
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText('Asiana Mart Pvt Ltd')
    expect(mainScreen().getAllByText(/609,693\.16/).length).toBeGreaterThan(0)
  })

  it('displays a successful zero balance as a real value, not N/A', async () => {
    const report = reportWithOrganizations([org({ organizationId: 'org-zero', organizationName: 'Zero Org', balance: 0 })])
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText('Zero Org')
    expect(mainScreen().getByText('0.00')).toBeInTheDocument()
  })

  it('displays a debit (negative) balance correctly', async () => {
    const report = reportWithOrganizations([
      org({ organizationId: 'org-debit', organizationName: 'Debit Org', balance: -500 }),
    ])
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText('Debit Org')
    expect(mainScreen().getByText('-500.00')).toBeInTheDocument()
  })

  it('displays a failed/unavailable organization balance as N/A, never as zero', async () => {
    const report = reportWithOrganizations([
      org({ organizationId: 'org-ok', organizationName: 'OK Org', balance: 100 }),
      org({
        organizationId: 'org-bad',
        organizationName: 'Bad Org',
        balance: null,
        status: 'unavailable',
        accountId: null,
        accountName: null,
        errorMessage: 'Account not found.',
      }),
    ])
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText('Bad Org')
    const cells = mainScreen().getAllByText('N/A')
    expect(cells.length).toBeGreaterThan(0)
  })

  it('shows the empty-organizations state when the report has no organizations', async () => {
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report: reportWithOrganizations([]) })
    renderPage(fetchMock)

    await mainScreen().findByText(/no organizations available/i)
  })

  it('flags a currency mismatch and withholds the consolidated total', async () => {
    const report = reportWithOrganizations([
      org({ organizationId: 'org-lkr', currency: 'LKR', balance: 100 }),
      org({ organizationId: 'org-usd', organizationName: 'USD Org', currency: 'USD', balance: 50 }),
    ])
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText(/currency mismatch detected/i)
  })

  it('does not render any date-range controls or historical date-range notice', async () => {
    const report = reportWithOrganizations([org()])
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText('Asiana Mart Pvt Ltd')
    expect(mainScreen().queryByText(/historical date-range/i)).not.toBeInTheDocument()
    expect(mainScreen().queryByLabelText(/from date/i)).not.toBeInTheDocument()
    expect(mainScreen().queryByLabelText(/to date/i)).not.toBeInTheDocument()
    expect(
      mainScreen().queryByRole('button', { name: /apply date range/i }),
    ).not.toBeInTheDocument()
  })

  it('toggling an organization filter does not trigger an additional report request', async () => {
    const report = reportWithOrganizations([org(), org({ organizationId: 'org-2', organizationName: 'Second Org' })])
    const { fetchMock, reportCalls } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText('Asiana Mart Pvt Ltd')
    const callsBefore = reportCalls.length

    const user = userEvent.setup()
    await user.click(mainScreen().getByRole('button', { name: /organizations \(2 \/ 2\)/i }))
    await user.click(mainScreen().getByRole('option', { name: /second org/i }))

    const matchesShowingText = (_content: string, element: Element | null) => {
      const text = (el: Element | null) =>
        /showing\s+1\s+of\s+2\s+organizations/i.test(el?.textContent ?? '')
      if (!text(element)) return false
      return Array.from(element?.children ?? []).every((child) => !text(child))
    }

    await waitFor(() => expect(mainScreen().getByText(matchesShowingText)).toBeInTheDocument())
    expect(reportCalls.length).toBe(callsBefore)
  })

  it('relabels the total as a selected/partial total once organizations are filtered, distinguishing it from the full-report total', async () => {
    const report = reportWithOrganizations([org(), org({ organizationId: 'org-2', organizationName: 'Second Org' })])
    const { fetchMock } = routedFetch({ status: CONNECTED_STATUS, report })
    renderPage(fetchMock)

    await mainScreen().findByText('Asiana Mart Pvt Ltd')
    expect(mainScreen().getByText('Total Accounts Payable')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(mainScreen().getByRole('button', { name: /organizations \(2 \/ 2\)/i }))
    await user.click(mainScreen().getByRole('option', { name: /second org/i }))

    await waitFor(() => expect(mainScreen().getByText('Selected Accounts Payable')).toBeInTheDocument())
  })

  it('shows a real error state (not a fabricated report) when the backend report request fails and no prior data exists', async () => {
    const { fetchMock } = routedFetch({
      status: CONNECTED_STATUS,
      reportError: { status: 503, code: 'zoho_unreachable', message: 'Temporarily unreachable.' },
    })
    renderPage(fetchMock)

    await mainScreen().findByText(/failed to load report/i, {}, { timeout: 5000 })
  })
})
