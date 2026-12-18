import { Building2, Database, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatTimestamp } from '../utils/formatters'

interface ReportHeaderProps {
  dataSourceLabel?: string
  generatedAt?: string | null
  isRefreshing?: boolean
  onRefresh?: () => void
  authPanel?: ReactNode
  syncControls?: ReactNode
}

/**
 * Top application and report header identifying the report scope, data source,
 * latest successful timestamp, and manual refresh control.
 */
export function ReportHeader({
  dataSourceLabel = 'Zoho Books (Live)',
  generatedAt,
  isRefreshing = false,
  onRefresh,
  authPanel,
  syncControls,
}: ReportHeaderProps) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div className="flex items-start gap-3.5 sm:items-center">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Consolidated Finance Report
            </p>
            <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Accounts Payable
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Consolidated balances across all organizations
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {authPanel}
          {generatedAt && (
            <span className="text-xs text-slate-500">
              Last updated {formatTimestamp(generatedAt)}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800">
            <Database className="h-3.5 w-3.5" />
            Data Source: {dataSourceLabel}
          </span>
          {syncControls}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              aria-busy={isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-blue-700' : 'text-slate-600'}`}
              />
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
