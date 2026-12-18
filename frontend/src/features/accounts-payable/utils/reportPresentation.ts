import type { ConsolidatedAccountsPayableReport } from '../types'
import { hasValidBalance } from './accountsPayableCalculations'
import { formatAmount, formatCurrencyAmount, formatTimestamp } from './formatters'

/**
 * Shared vertical organization-row presentation for PDF Export and Print
 * Report, so both stay visually and numerically identical. Never
 * recalculates financial totals — all figures come from the already
 * validated `report.summary`.
 */
export interface OrganizationReportRow {
  rowNumber: number
  organizationName: string
  currency: string
  balance: number | null
  isValid: boolean
}

/**
 * Sorts organizations by balance descending, with organizations that have
 * no valid balance placed after all valid ones (original relative order
 * preserved within each group). Assigns sequential row numbers.
 */
export function buildSortedOrganizationRows(
  report: ConsolidatedAccountsPayableReport,
): OrganizationReportRow[] {
  const indexed = report.organizations.map((org, index) => ({ org, index }))

  indexed.sort((a, b) => {
    const aValid = hasValidBalance(a.org)
    const bValid = hasValidBalance(b.org)
    if (aValid !== bValid) return aValid ? -1 : 1
    if (aValid && bValid) {
      return (b.org.balance as number) - (a.org.balance as number)
    }
    return a.index - b.index
  })

  return indexed.map(({ org }, position) => ({
    rowNumber: position + 1,
    organizationName: org.organizationName,
    currency: org.currency,
    balance: hasValidBalance(org) ? org.balance : null,
    isValid: hasValidBalance(org),
  }))
}

/** "Balance (LKR)" when a single reporting currency applies, else plain "Balance". */
export function buildBalanceColumnLabel(
  report: ConsolidatedAccountsPayableReport,
): string {
  const { summary } = report
  if (summary.hasCurrencyMismatch) return 'Balance'
  return summary.reportingCurrency
    ? `Balance (${summary.reportingCurrency})`
    : 'Balance'
}

/** Cell text for a single organization row's balance column. */
export function buildOrganizationBalanceCellText(
  row: OrganizationReportRow,
  report: ConsolidatedAccountsPayableReport,
): string {
  if (!row.isValid || row.balance === null) return 'N/A'
  return report.summary.hasCurrencyMismatch
    ? formatCurrencyAmount(row.balance, row.currency)
    : formatAmount(row.balance)
}

/** Grand Total cell text, withheld on a currency mismatch, never a fabricated sum. */
export function buildGrandTotalCellText(
  report: ConsolidatedAccountsPayableReport,
): string {
  const { summary } = report
  if (summary.hasCurrencyMismatch) return 'Withheld (Currency Mismatch)'
  if (summary.total === null) return 'N/A'
  return formatAmount(summary.total)
}

export interface ReportSummaryPresentation {
  totalLabel: string
  totalDisplay: string
  organizationsSelected: number
  retrievedCount: number
  reportStatus: string
  currencyLabel: string
}

/** Financial Summary block shared by PDF Export and Print Report. */
export function buildReportSummaryPresentation(
  report: ConsolidatedAccountsPayableReport,
): ReportSummaryPresentation {
  const { summary, organizations } = report

  const reportStatus = summary.hasCurrencyMismatch
    ? 'Currency Mismatch'
    : summary.isComplete
      ? 'Complete'
      : 'Incomplete'

  const totalDisplay = summary.hasCurrencyMismatch
    ? 'Withheld (Currency Mismatch)'
    : summary.total !== null
      ? formatCurrencyAmount(summary.total, summary.reportingCurrency)
      : 'N/A'

  const currencyLabel = summary.hasCurrencyMismatch
    ? `Mixed (${summary.currenciesFound.join(', ')})`
    : (summary.reportingCurrency ?? 'N/A')

  return {
    totalLabel: 'Total Accounts Payable',
    totalDisplay,
    organizationsSelected: organizations.length,
    retrievedCount: summary.successfulCount,
    reportStatus,
    currencyLabel,
  }
}

/** Non-financial warning strings shared by PDF Export and Print Report. */
export function buildReportWarnings(
  report: ConsolidatedAccountsPayableReport,
  isStaleData = false,
  staleDataMessage?: string,
): string[] {
  const { summary } = report
  const warnings: string[] = []

  if (report.warnings.length > 0) {
    warnings.push(`Report Warnings: ${report.warnings.join(' ')}`)
  }

  if (isStaleData) {
    warnings.push(
      `Stale Data Warning: ${staleDataMessage ? `${staleDataMessage} ` : ''}Exported from last successfully retrieved report.`,
    )
  }

  if (summary.hasCurrencyMismatch) {
    warnings.push(
      `Currency Mismatch Warning: Multiple currencies detected (${summary.currenciesFound.join(', ')}). Consolidated total is withheld.`,
    )
  }

  if (summary.missingBalanceCount > 0) {
    warnings.push(
      `Incomplete Report Warning: ${summary.missingBalanceCount} organization(s) missing a valid balance (${summary.successfulCount} of ${summary.totalOrganizations} retrieved). Unavailable balances are shown as N/A.`,
    )
  }

  return warnings
}

/** "Report Generated" timestamp — always the current export/print moment. */
export function formatReportGeneratedAt(): string {
  return formatTimestamp(new Date().toISOString())
}

/** "Last Retrieved" timestamp — when the underlying report data was fetched. */
export function formatReportLastRetrieved(
  report: ConsolidatedAccountsPayableReport,
): string {
  return formatTimestamp(report.generatedAt)
}
