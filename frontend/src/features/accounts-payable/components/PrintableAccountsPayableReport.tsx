import type { ConsolidatedAccountsPayableReport } from '../types'
import {
  buildBalanceColumnLabel,
  buildGrandTotalCellText,
  buildOrganizationBalanceCellText,
  buildReportSummaryPresentation,
  buildReportWarnings,
  buildSortedOrganizationRows,
  formatReportGeneratedAt,
  formatReportLastRetrieved,
} from '../utils/reportPresentation'

interface PrintableAccountsPayableReportProps {
  report: ConsolidatedAccountsPayableReport
  totalAvailableOrganizations: number
  dataSourceLabel?: string
  isStaleData?: boolean
  staleDataMessage?: string
}

/**
 * Dedicated print-only layout for the currently filtered Accounts Payable
 * report. Mirrors the PDF Export's header / financial summary / vertical
 * organization table / footer structure (via `reportPresentation`), hidden
 * on screen (`hidden print:block`) and rendered cleanly via `window.print()`.
 */
export function PrintableAccountsPayableReport({
  report,
  dataSourceLabel = 'Zoho Books (Live)',
  isStaleData = false,
  staleDataMessage,
}: PrintableAccountsPayableReportProps) {
  const summaryPresentation = buildReportSummaryPresentation(report)
  const warnings = buildReportWarnings(report, isStaleData, staleDataMessage)
  const rows = buildSortedOrganizationRows(report)
  const balanceColumnLabel = buildBalanceColumnLabel(report)
  const grandTotalCellText = buildGrandTotalCellText(report)

  return (
    <section
      aria-label="Printable Accounts Payable Report"
      className="print-only hidden bg-white text-slate-900"
    >
      <div className="border-b border-slate-300 pb-3">
        <h1 className="text-lg font-bold text-slate-900">
          Consolidated Accounts Payable Report
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          {formatReportGeneratedAt()} | {dataSourceLabel}
        </p>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-8 gap-y-2 rounded border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
        <p>
          <span className="block text-slate-500">
            {summaryPresentation.totalLabel}
          </span>
          <span className="text-sm font-bold text-slate-900">
            {summaryPresentation.totalDisplay}
          </span>
        </p>
        <p>
          <span className="block text-slate-500">Organizations</span>
          <span className="text-sm font-bold text-slate-900">
            {summaryPresentation.organizationsSelected}
          </span>
        </p>
        <p>
          <span className="block text-slate-500">Retrieved</span>
          <span className="text-sm font-bold text-slate-900">
            {summaryPresentation.retrievedCount} of{' '}
            {summaryPresentation.organizationsSelected}
          </span>
        </p>
        <p>
          <span className="block text-slate-500">Report Status</span>
          <span className="text-sm font-bold text-slate-900">
            {summaryPresentation.reportStatus}
          </span>
        </p>
      </div>

      {warnings.length > 0 && (
        <div className="mt-3 space-y-1.5 text-xs">
          {warnings.map((warning) => (
            <p
              key={warning}
              className={`rounded border px-3 py-1.5 ${
                warning.startsWith('Currency Mismatch')
                  ? 'border-red-300 bg-red-50 text-red-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              {warning}
            </p>
          ))}
        </div>
      )}

      <div className="mt-4">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-100 text-slate-800">
              <th
                scope="col"
                className="w-10 border border-slate-300 px-2.5 py-2 text-center font-semibold"
              >
                No.
              </th>
              <th
                scope="col"
                className="border border-slate-300 px-2.5 py-2 text-left font-semibold"
              >
                Organization
              </th>
              <th
                scope="col"
                className="border border-slate-300 px-2.5 py-2 text-right font-semibold"
              >
                {balanceColumnLabel}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.rowNumber}
                className="odd:bg-white even:bg-slate-50"
              >
                <td className="border border-slate-300 px-2.5 py-2 text-center tabular-nums text-slate-700">
                  {row.rowNumber}
                </td>
                <td className="border border-slate-300 px-2.5 py-2 text-left text-slate-900">
                  {row.organizationName}
                </td>
                <td
                  className={`border border-slate-300 px-2.5 py-2 text-right tabular-nums ${
                    row.isValid ? 'text-slate-900' : 'font-medium text-amber-800'
                  }`}
                >
                  {buildOrganizationBalanceCellText(row, report)}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-200 font-bold text-slate-900">
              <td
                colSpan={2}
                className="border border-slate-300 px-2.5 py-2.5 text-left"
              >
                Grand Total
              </td>
              <td className="border border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                {grandTotalCellText}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-slate-300 pt-2 text-[10px] text-slate-500">
        <span>
          Last Retrieved: {formatReportLastRetrieved(report)} | Report
          Generated: {formatReportGeneratedAt()}
        </span>
        <span>Consolidated Finance Report</span>
      </div>
    </section>
  )
}
