import {
  AlertTriangle,
  Building,
  CheckCircle2,
  Landmark,
  ShieldAlert,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { ConsolidatedAccountsPayableSummary, CurrencyCode } from '../types'
import { formatCurrencyAmount } from '../utils/formatters'

interface SummaryCardItemProps {
  label: string
  value: string
  helperText: string
  icon: ReactNode
  accentClassName?: string
}

function SummaryCardItem({
  label,
  value,
  helperText,
  icon,
  accentClassName = 'bg-slate-100 text-slate-700',
}: SummaryCardItemProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {label}
          </p>
          <p className="mt-2 truncate text-xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-2xl">
            {value}
          </p>
        </div>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${accentClassName}`}
        >
          {icon}
        </div>
      </div>
      <p className="mt-2.5 text-xs text-slate-600">{helperText}</p>
    </div>
  )
}

interface SummaryCardsProps {
  summary: ConsolidatedAccountsPayableSummary
  isFiltered?: boolean
  totalAvailableOrganizations?: number
  fullReportTotal?: number | null
  fullReportCurrency?: CurrencyCode | null
}

/**
 * Displays key consolidated metrics derived from the report summary model.
 * Clearly distinguishes filtered selection totals from full-report totals.
 */
export function SummaryCards({
  summary,
  isFiltered = false,
  totalAvailableOrganizations,
  fullReportTotal,
  fullReportCurrency,
}: SummaryCardsProps) {
  const isPartial =
    !summary.hasCurrencyMismatch &&
    summary.missingBalanceCount > 0 &&
    summary.total !== null

  let totalLabel = isFiltered
    ? 'Selected Accounts Payable'
    : 'Total Accounts Payable'
  if (isPartial) {
    totalLabel = isFiltered
      ? 'Partial Selected Total'
      : 'Partial Accounts Payable'
  }

  let totalValue = 'N/A'
  if (summary.hasCurrencyMismatch) {
    totalValue = 'Withheld'
  } else if (summary.total !== null) {
    totalValue = formatCurrencyAmount(summary.total, summary.reportingCurrency)
  }

  let totalHelper = 'No valid balances available'
  if (summary.hasCurrencyMismatch) {
    totalHelper = `Multiple currencies (${summary.currenciesFound.join(', ')})`
  } else if (summary.isComplete) {
    totalHelper = isFiltered
      ? `Sum of ${summary.successfulCount} selected organizations`
      : `Sum of ${summary.successfulCount} organizations in ${summary.reportingCurrency ?? 'reporting currency'}`
  } else if (isPartial) {
    totalHelper = `Partial sum of ${summary.successfulCount} of ${summary.totalOrganizations} organizations (incomplete)`
  }

  if (
    isFiltered &&
    fullReportTotal !== undefined &&
    fullReportTotal !== null &&
    !summary.hasCurrencyMismatch
  ) {
    totalHelper += ` · Full total: ${formatCurrencyAmount(fullReportTotal, fullReportCurrency ?? null)}`
  }

  let statusValue = 'Complete'
  let statusHelper = isFiltered
    ? `All ${summary.totalOrganizations} selected balances retrieved`
    : `All ${summary.totalOrganizations} organization balances retrieved`
  let statusAccent = 'bg-emerald-50 text-emerald-700'
  let statusIcon = <CheckCircle2 className="h-4.5 w-4.5" />

  if (summary.hasCurrencyMismatch) {
    statusValue = 'Currency Mismatch'
    statusHelper = 'Consolidation blocked across mixed currencies'
    statusAccent = 'bg-red-50 text-red-700'
    statusIcon = <ShieldAlert className="h-4.5 w-4.5" />
  } else if (!summary.isComplete) {
    statusValue = 'Incomplete'
    statusHelper = `${summary.missingBalanceCount} missing or unavailable`
    statusAccent = 'bg-amber-50 text-amber-700'
    statusIcon = <AlertTriangle className="h-4.5 w-4.5" />
  }

  const orgCardLabel = isFiltered
    ? 'Selected Organizations'
    : 'Total Organizations'
  const orgCardValue =
    isFiltered && totalAvailableOrganizations !== undefined
      ? `${summary.totalOrganizations} / ${totalAvailableOrganizations}`
      : String(summary.totalOrganizations)
  const orgHelper = `${summary.successfulCount} retrieved · ${summary.failedCount} failed · ${summary.unavailableCount} unavailable`

  return (
    <section
      aria-label="Accounts Payable Summary"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <SummaryCardItem
        label={totalLabel}
        value={totalValue}
        helperText={totalHelper}
        icon={<Landmark className="h-4.5 w-4.5" />}
        accentClassName="bg-blue-50 text-blue-700"
      />
      <SummaryCardItem
        label={orgCardLabel}
        value={orgCardValue}
        helperText={orgHelper}
        icon={<Building className="h-4.5 w-4.5" />}
        accentClassName="bg-slate-100 text-slate-700"
      />
      <SummaryCardItem
        label="Report Completion Status"
        value={statusValue}
        helperText={statusHelper}
        icon={statusIcon}
        accentClassName={statusAccent}
      />
    </section>
  )
}
