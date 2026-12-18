import type { ConsolidatedAccountsPayableSummary } from '../types'
import {
  CurrencyMismatchNotice,
  IncompleteReportNotice,
  ReportWarningsNotice,
} from './ReportStates'

interface ReportStatusProps {
  summary: ConsolidatedAccountsPayableSummary
  /**
   * Backend-surfaced report warnings (Phase 9.4), always from the full
   * report — never hidden merely because a locally filtered subset is
   * complete.
   */
  warnings?: string[]
}

/**
 * Displays report-level validation notices for incomplete data, currency
 * mismatches, and any other backend-surfaced warning.
 */
export function ReportStatus({ summary, warnings = [] }: ReportStatusProps) {
  if (!summary.hasCurrencyMismatch && summary.isComplete && warnings.length === 0) {
    return null
  }

  return (
    <section aria-label="Report Status Notices" className="space-y-3">
      {summary.hasCurrencyMismatch && (
        <CurrencyMismatchNotice currenciesFound={summary.currenciesFound} />
      )}
      {summary.missingBalanceCount > 0 && (
        <IncompleteReportNotice
          successfulCount={summary.successfulCount}
          totalOrganizations={summary.totalOrganizations}
          missingBalanceCount={summary.missingBalanceCount}
        />
      )}
      <ReportWarningsNotice warnings={warnings} />
    </section>
  )
}
