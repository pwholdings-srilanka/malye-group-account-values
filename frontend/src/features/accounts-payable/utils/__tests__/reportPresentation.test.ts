import { describe, expect, it } from 'vitest'
import type {
  ConsolidatedAccountsPayableReport,
  OrganizationAccountsPayable,
} from '../../types'
import { buildConsolidatedSummary } from '../accountsPayableCalculations'
import {
  buildBalanceColumnLabel,
  buildGrandTotalCellText,
  buildOrganizationBalanceCellText,
  buildReportSummaryPresentation,
  buildReportWarnings,
  buildSortedOrganizationRows,
  formatReportLastRetrieved,
} from '../reportPresentation'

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
  return {
    accountName: 'Accounts Payable',
    reportingCurrency: organizations[0]?.currency ?? null,
    organizations,
    summary: buildConsolidatedSummary(organizations),
    generatedAt: '2026-01-01T00:00:00.000Z',
    isComplete: buildConsolidatedSummary(organizations).isComplete,
    warnings: [],
    ...overrides,
  }
}

describe('reportPresentation', () => {
  it('sorts organizations by balance descending with valid balances first', () => {
    const report = reportFrom([
      org({ organizationId: 'a', organizationName: 'A', balance: 50 }),
      org({ organizationId: 'b', organizationName: 'B', balance: 500 }),
      org({
        organizationId: 'c',
        organizationName: 'C',
        balance: null,
        status: 'unavailable',
      }),
      org({ organizationId: 'd', organizationName: 'D', balance: 200 }),
    ])

    const rows = buildSortedOrganizationRows(report)

    expect(rows.map((r) => r.organizationName)).toEqual(['B', 'D', 'A', 'C'])
    expect(rows.map((r) => r.rowNumber)).toEqual([1, 2, 3, 4])
    expect(rows[3].isValid).toBe(false)
  })

  it('places multiple unavailable organizations after all valid ones, preserving original order', () => {
    const report = reportFrom([
      org({
        organizationId: 'x',
        organizationName: 'X',
        balance: null,
        status: 'failed',
      }),
      org({ organizationId: 'y', organizationName: 'Y', balance: 10 }),
      org({
        organizationId: 'z',
        organizationName: 'Z',
        balance: null,
        status: 'unavailable',
      }),
    ])

    const rows = buildSortedOrganizationRows(report)
    expect(rows.map((r) => r.organizationName)).toEqual(['Y', 'X', 'Z'])
  })

  it('formats the balance column label using the single reporting currency', () => {
    const report = reportFrom([org({ currency: 'LKR' })])
    expect(buildBalanceColumnLabel(report)).toBe('Balance (LKR)')
  })

  it('uses a plain "Balance" label on a currency mismatch', () => {
    const report = reportFrom([
      org({ organizationId: 'a', currency: 'LKR' }),
      org({ organizationId: 'b', currency: 'USD' }),
    ])
    expect(buildBalanceColumnLabel(report)).toBe('Balance')
  })

  it('never treats an unavailable balance as zero in the cell text', () => {
    const report = reportFrom([
      org({ balance: null, status: 'unavailable' }),
    ])
    const [row] = buildSortedOrganizationRows(report)
    expect(buildOrganizationBalanceCellText(row, report)).toBe('N/A')
  })

  it('displays a valid zero balance as a real value, not N/A', () => {
    const report = reportFrom([org({ balance: 0 })])
    const [row] = buildSortedOrganizationRows(report)
    expect(buildOrganizationBalanceCellText(row, report)).toBe('0.00')
  })

  it('withholds the Grand Total on a currency mismatch instead of summing mismatched currencies', () => {
    const report = reportFrom([
      org({ organizationId: 'a', currency: 'LKR', balance: 100 }),
      org({ organizationId: 'b', currency: 'USD', balance: 50 }),
    ])
    expect(buildGrandTotalCellText(report)).toBe(
      'Withheld (Currency Mismatch)',
    )
  })

  it('computes the Grand Total from valid balances only, formatted with thousands separators', () => {
    const report = reportFrom([
      org({ organizationId: 'a', balance: 9795968.13 }),
      org({ organizationId: 'b', balance: 5456666.94 }),
    ])
    expect(buildGrandTotalCellText(report)).toBe('15,252,635.07')
  })

  it('reports Organizations as the selected count and Retrieved as successful-of-selected', () => {
    const report = reportFrom([
      org({ organizationId: 'a', balance: 10 }),
      org({
        organizationId: 'b',
        balance: null,
        status: 'unavailable',
      }),
    ])
    const presentation = buildReportSummaryPresentation(report)
    expect(presentation.organizationsSelected).toBe(2)
    expect(presentation.retrievedCount).toBe(1)
    expect(presentation.reportStatus).toBe('Incomplete')
  })

  it('reports "Complete" only when every selected organization has a valid balance', () => {
    const report = reportFrom([
      org({ organizationId: 'a', balance: 10 }),
      org({ organizationId: 'b', balance: 20 }),
    ])
    expect(buildReportSummaryPresentation(report).reportStatus).toBe(
      'Complete',
    )
  })

  it('includes an incomplete-report warning with the correct retrieved/total counts', () => {
    const report = reportFrom([
      org({ organizationId: 'a', balance: 10 }),
      org({
        organizationId: 'b',
        balance: null,
        status: 'unavailable',
      }),
    ])
    const warnings = buildReportWarnings(report)
    expect(
      warnings.some((w) =>
        w.includes('1 organization(s) missing a valid balance (1 of 2 retrieved)'),
      ),
    ).toBe(true)
  })

  it('includes a stale-data warning only when isStaleData is true', () => {
    const report = reportFrom([org()])
    expect(buildReportWarnings(report, true, 'Network error.')).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Stale Data Warning: Network error.'),
      ]),
    )
    expect(buildReportWarnings(report, false)).toEqual([])
  })

  it('formats Last Retrieved from the report generation timestamp', () => {
    const report = reportFrom([org()], {
      generatedAt: '2026-03-01T10:00:00.000Z',
    })
    expect(formatReportLastRetrieved(report)).not.toBe('')
  })
})
