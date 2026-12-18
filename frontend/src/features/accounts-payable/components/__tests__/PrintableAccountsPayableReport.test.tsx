import { render, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type {
  ConsolidatedAccountsPayableReport,
  OrganizationAccountsPayable,
} from '../../types'
import { buildConsolidatedSummary } from '../../utils/accountsPayableCalculations'
import { PrintableAccountsPayableReport } from '../PrintableAccountsPayableReport'

function org(
  overrides: Partial<OrganizationAccountsPayable> = {},
): OrganizationAccountsPayable {
  return {
    organizationId: 'org-1',
    organizationName: 'Org 1',
    currency: 'LKR',
    accountId: 'acc-1',
    accountName: 'Accounts Payable',
    balance: 100,
    status: 'success',
    lastUpdated: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function reportFrom(
  organizations: OrganizationAccountsPayable[],
  overrides: Partial<ConsolidatedAccountsPayableReport> = {},
): ConsolidatedAccountsPayableReport {
  const summary = buildConsolidatedSummary(organizations)
  return {
    accountName: 'Accounts Payable',
    reportingCurrency: organizations[0]?.currency ?? null,
    organizations,
    summary,
    generatedAt: '2026-01-01T00:00:00.000Z',
    isComplete: summary.isComplete,
    warnings: [],
    ...overrides,
  }
}

describe('PrintableAccountsPayableReport', () => {
  it('renders exactly three table columns: No., Organization, Balance', () => {
    const report = reportFrom([org()])
    const { getByRole } = render(
      <PrintableAccountsPayableReport
        report={report}
        totalAvailableOrganizations={1}
      />,
    )

    const table = getByRole('table')
    const headerCells = within(table).getAllByRole('columnheader')
    expect(headerCells).toHaveLength(3)
    expect(headerCells[0]).toHaveTextContent('No.')
    expect(headerCells[1]).toHaveTextContent('Organization')
    expect(headerCells[2]).toHaveTextContent('Balance (LKR)')
  })

  it('never renders a Share or Percentage Contribution column', () => {
    const report = reportFrom([org()])
    const { queryByText } = render(
      <PrintableAccountsPayableReport
        report={report}
        totalAvailableOrganizations={1}
      />,
    )
    expect(queryByText(/share/i)).not.toBeInTheDocument()
    expect(queryByText(/percentage contribution/i)).not.toBeInTheDocument()
  })

  it('sorts organizations by balance descending and numbers rows sequentially', () => {
    const report = reportFrom([
      org({ organizationId: 'a', organizationName: 'Low Org', balance: 10 }),
      org({ organizationId: 'b', organizationName: 'High Org', balance: 999 }),
    ])
    const { getByRole } = render(
      <PrintableAccountsPayableReport
        report={report}
        totalAvailableOrganizations={2}
      />,
    )

    const rows = within(getByRole('table')).getAllByRole('row')
    // rows[0] is the header row
    expect(rows[1]).toHaveTextContent('High Org')
    expect(rows[1]).toHaveTextContent('1')
    expect(rows[2]).toHaveTextContent('Low Org')
    expect(rows[2]).toHaveTextContent('2')
  })

  it('renders the Grand Total exactly once, merging the first two cells', () => {
    const report = reportFrom([
      org({ organizationId: 'a', balance: 100 }),
      org({ organizationId: 'b', balance: 200 }),
    ])
    const { getAllByText, getByText } = render(
      <PrintableAccountsPayableReport
        report={report}
        totalAvailableOrganizations={2}
      />,
    )

    expect(getAllByText('Grand Total')).toHaveLength(1)
    const grandTotalCell = getByText('Grand Total').closest('td')
    expect(grandTotalCell).toHaveAttribute('colspan', '2')
    expect(getByText('300.00')).toBeInTheDocument()
  })

  it('displays unavailable balances as N/A, never as zero', () => {
    const report = reportFrom([
      org({ organizationId: 'a', balance: null, status: 'unavailable' }),
    ])
    const { getAllByText } = render(
      <PrintableAccountsPayableReport
        report={report}
        totalAvailableOrganizations={1}
      />,
    )
    expect(getAllByText('N/A').length).toBeGreaterThan(0)
  })

  it('never renders historical date-range controls or notices', () => {
    const report = reportFrom([org()])
    const { queryByText, queryByLabelText } = render(
      <PrintableAccountsPayableReport
        report={report}
        totalAvailableOrganizations={1}
      />,
    )
    expect(queryByText(/historical date-range/i)).not.toBeInTheDocument()
    expect(queryByText(/requested report period/i)).not.toBeInTheDocument()
    expect(queryByLabelText(/from date/i)).not.toBeInTheDocument()
    expect(queryByLabelText(/to date/i)).not.toBeInTheDocument()
  })

  it('shows the Financial Summary fields: total, organizations, retrieved, and status', () => {
    const report = reportFrom([
      org({ organizationId: 'a', balance: 100 }),
      org({ organizationId: 'b', balance: null, status: 'unavailable' }),
    ])
    const { getByText } = render(
      <PrintableAccountsPayableReport
        report={report}
        totalAvailableOrganizations={2}
      />,
    )
    expect(getByText('Total Accounts Payable')).toBeInTheDocument()
    expect(getByText('Organizations')).toBeInTheDocument()
    expect(getByText('1 of 2')).toBeInTheDocument()
    expect(getByText('Incomplete')).toBeInTheDocument()
  })
})
