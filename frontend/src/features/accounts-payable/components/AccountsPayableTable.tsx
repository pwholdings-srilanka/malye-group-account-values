import type { ConsolidatedAccountsPayableReport } from '../types'
import { hasValidBalance } from '../utils/accountsPayableCalculations'
import { formatAmount, formatCurrencyAmount } from '../utils/formatters'

interface AccountsPayableTableProps {
  report: ConsolidatedAccountsPayableReport
}

/**
 * Consolidated Accounts Payable matrix table:
 * Account | Total | Company 1 | Company 2 | ... | Company N
 * Keeps Account and Total columns sticky during horizontal scroll.
 */
export function AccountsPayableTable({ report }: AccountsPayableTableProps) {
  const { accountName, organizations, summary } = report

  const isPartialTotal =
    !summary.hasCurrencyMismatch &&
    summary.missingBalanceCount > 0 &&
    summary.total !== null

  const totalColumnLabel = isPartialTotal ? 'Partial Total' : 'Total'

  const formattedTotal =
    !summary.hasCurrencyMismatch && summary.total !== null
      ? formatCurrencyAmount(summary.total, summary.reportingCurrency)
      : 'N/A'

  return (
    <section
      aria-label="Consolidated Accounts Payable Table"
      className="rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-col gap-1 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Consolidated Balances by Organization
          </h2>
          <p className="text-xs text-slate-500">
            Scroll horizontally to inspect all {organizations.length}{' '}
            organizations. Account and {totalColumnLabel} columns remain pinned.
          </p>
        </div>
        {summary.reportingCurrency && (
          <span className="inline-flex w-fit items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
            Currency: {summary.reportingCurrency}
          </span>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <table className="w-max min-w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <th
                scope="col"
                className="sticky left-0 z-20 w-[136px] min-w-[136px] border-r border-slate-200 bg-slate-50 px-4 py-3.5 text-left sm:w-[176px] sm:min-w-[176px]"
              >
                Account
              </th>
              <th
                scope="col"
                className="sticky left-[136px] z-20 w-[168px] min-w-[168px] border-r border-slate-200 bg-blue-50 px-4 py-3.5 text-right text-blue-950 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] sm:left-[176px] sm:w-[200px] sm:min-w-[200px]"
              >
                <div>{totalColumnLabel}</div>
                {summary.reportingCurrency && (
                  <div className="mt-0.5 text-[11px] font-medium text-blue-700">
                    {summary.reportingCurrency}
                  </div>
                )}
              </th>
              {organizations.map((org) => (
                <th
                  key={org.organizationId}
                  scope="col"
                  className="min-w-[152px] border-r border-slate-100 px-4 py-3.5 text-right last:border-r-0"
                >
                  <div className="whitespace-nowrap text-slate-800">
                    {org.organizationName}
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                    {org.currency}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200 bg-white">
            <tr className="transition-colors hover:bg-slate-50/70">
              <th
                scope="row"
                className="sticky left-0 z-10 w-[136px] min-w-[136px] border-r border-slate-200 bg-white px-4 py-4 text-left font-semibold text-slate-900 sm:w-[176px] sm:min-w-[176px]"
              >
                {accountName}
              </th>
              <td
                className={`sticky left-[136px] z-10 w-[168px] min-w-[168px] border-r border-slate-200 bg-blue-50 px-4 py-4 text-right font-semibold tabular-nums shadow-[4px_0_8px_-4px_rgba(15,23,42,0.12)] sm:left-[176px] sm:w-[200px] sm:min-w-[200px] ${
                  formattedTotal === 'N/A' ? 'text-amber-700' : 'text-blue-950'
                }`}
              >
                {formattedTotal}
              </td>
              {organizations.map((org) => {
                const isValid = hasValidBalance(org) && org.balance !== null
                const cellDisplay = isValid
                  ? summary.hasCurrencyMismatch
                    ? formatCurrencyAmount(org.balance as number, org.currency)
                    : formatAmount(org.balance as number)
                  : 'N/A'

                return (
                  <td
                    key={org.organizationId}
                    className={`min-w-[152px] border-r border-slate-100 px-4 py-4 text-right whitespace-nowrap tabular-nums last:border-r-0 ${
                      isValid
                        ? 'font-medium text-slate-900'
                        : 'font-medium text-amber-700'
                    }`}
                    title={
                      isValid
                        ? `${org.organizationName}: ${formatCurrencyAmount(org.balance as number, org.currency)}`
                        : org.errorMessage ?? `${org.organizationName}: ${org.status}`
                    }
                  >
                    {cellDisplay}
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
