import {
  AlertTriangle,
  CheckCircle2,
  FileX2,
  Link2,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import type { CurrencyCode } from '../types'

interface ReportErrorStateProps {
  message?: string
  onRetry?: () => void
}

interface ReportEmptyStateProps {
  title?: string
  description?: string
}

interface IncompleteReportNoticeProps {
  successfulCount: number
  totalOrganizations: number
  missingBalanceCount: number
}

interface CurrencyMismatchNoticeProps {
  currenciesFound: CurrencyCode[]
}

interface StaleDataNoticeProps {
  message?: string
  isRetrying?: boolean
  onRetry?: () => void
}

interface NotConnectedStateProps {
  onConnect: () => void
}

/**
 * Presented when no active Zoho Books OAuth session exists. No report
 * request is made and no mock data is shown while disconnected.
 */
export function NotConnectedState({ onConnect }: NotConnectedStateProps) {
  return (
    <section className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-10 text-center shadow-xs">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-blue-700">
        <Link2 className="h-5 w-5" />
      </div>
      <h2 className="mt-4 text-base font-semibold text-slate-900">
        Connect to Zoho Books
      </h2>
      <p className="mt-1.5 max-w-md text-sm text-slate-600">
        Connect your Zoho Books account to load the live consolidated
        Accounts Payable report. No data is fetched until a connection is
        established.
      </p>
      <button
        type="button"
        onClick={onConnect}
        className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white shadow-2xs transition-colors hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
      >
        <Link2 className="h-4 w-4" />
        Connect to Zoho Books
      </button>
    </section>
  )
}

/**
 * Shown once a Server-based Zoho OAuth session is authenticated, but
 * before live organization/balance retrieval through the backend exists
 * (Phase 9.4). Deliberately honest: no mock balances or fabricated totals
 * are shown in their place.
 */
export function DataIntegrationPendingState() {
  return (
    <section className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-10 text-center shadow-xs">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
        <CheckCircle2 className="h-5 w-5" />
      </div>
      <h2 className="mt-4 text-base font-semibold text-slate-900">
        Connected to Zoho Books
      </h2>
      <p className="mt-1.5 max-w-md text-sm text-slate-600">
        Your Zoho Books session is authenticated through the backend.
        Consolidated Accounts Payable data retrieval through this
        authenticated backend session has not been implemented yet. No
        mock or placeholder figures are shown in its place.
      </p>
    </section>
  )
}

/**
 * Loading state presentation for the Accounts Payable dashboard.
 */
export function ReportLoadingState() {
  return (
    <section
      aria-busy="true"
      aria-label="Loading Accounts Payable report"
      className="space-y-6"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
            <div className="mt-3 h-7 w-44 animate-pulse rounded bg-slate-200" />
            <div className="mt-2 h-3.5 w-28 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>

      <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-10 text-center shadow-xs">
        <Loader2 className="h-7 w-7 animate-spin text-blue-700" />
        <p className="mt-3 text-sm font-medium text-slate-800">
          Loading consolidated Accounts Payable report...
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Retrieving organization balances
        </p>
      </div>
    </section>
  )
}

/**
 * Error state presentation when report retrieval fails.
 */
export function ReportErrorState({
  message = 'Unable to load the consolidated Accounts Payable report.',
  onRetry,
}: ReportErrorStateProps) {
  return (
    <section
      role="alert"
      className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-white p-10 text-center shadow-xs"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
        <ShieldAlert className="h-5 w-5" />
      </div>
      <h2 className="mt-4 text-base font-semibold text-slate-900">
        Failed to Load Report
      </h2>
      <p className="mt-1.5 max-w-md text-sm text-slate-600">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-5 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
        >
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
      )}
    </section>
  )
}

/**
 * Empty state presentation when no organization records exist.
 */
export function ReportEmptyState({
  title = 'No Organizations Available',
  description = 'No Accounts Payable organization records were returned for this report.',
}: ReportEmptyStateProps) {
  return (
    <section className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-10 text-center shadow-xs">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <FileX2 className="h-5 w-5" />
      </div>
      <h2 className="mt-4 text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm text-slate-600">{description}</p>
    </section>
  )
}

/**
 * Explicit warning banner when one or more organizations have missing or unavailable balances.
 */
export function IncompleteReportNotice({
  successfulCount,
  totalOrganizations,
  missingBalanceCount,
}: IncompleteReportNoticeProps) {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-amber-950"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
      <div className="text-sm">
        <p className="font-semibold">Incomplete Report</p>
        <p className="mt-0.5 text-amber-900">
          {missingBalanceCount}{' '}
          {missingBalanceCount === 1 ? 'organization is' : 'organizations are'}{' '}
          missing a valid balance ({successfulCount} of {totalOrganizations}{' '}
          retrieved). Missing balances are shown as N/A and excluded from the
          partial total.
        </p>
      </div>
    </div>
  )
}

/**
 * Explicit warning banner when organizations report in multiple currencies.
 */
export function CurrencyMismatchNotice({
  currenciesFound,
}: CurrencyMismatchNoticeProps) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-red-950"
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
      <div className="text-sm">
        <p className="font-semibold">Currency Mismatch Detected</p>
        <p className="mt-0.5 text-red-900">
          Organizations report in multiple currencies (
          {currenciesFound.join(', ')}). Consolidated total is withheld to
          prevent adding different currencies without conversion.
        </p>
      </div>
    </div>
  )
}

/**
 * Explicit banner for backend-surfaced report warnings that do not map to
 * an existing notice (e.g. numeric-precision issues). Always reflects the
 * full report's warnings, regardless of the currently selected/filtered
 * organization subset.
 */
export function ReportWarningsNotice({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-amber-950"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
      <div className="text-sm">
        <p className="font-semibold">Report Warnings</p>
        <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-amber-900">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/**
 * Explicit warning banner when a refresh fails and previously loaded data is retained.
 */
export function StaleDataNotice({
  message = 'Unable to refresh report data.',
  isRetrying = false,
  onRetry,
}: StaleDataNoticeProps) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-amber-950 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div className="text-sm">
          <p className="font-semibold">Displayed Data May Be Stale</p>
          <p className="mt-0.5 text-amber-900">
            {message} Showing the last successfully retrieved report.
          </p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100/60 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`}
          />
          {isRetrying ? 'Retrying...' : 'Retry'}
        </button>
      )}
    </div>
  )
}
