import { Download, FileText, Loader2, Printer, RotateCcw } from 'lucide-react'
import type { OrganizationAccountsPayable } from '../types'
import { OrganizationFilter } from './OrganizationFilter'

interface ReportToolbarProps {
  organizations: readonly OrganizationAccountsPayable[]
  selectedIdSet: ReadonlySet<string>
  selectedCount: number
  totalCount: number
  isFiltered: boolean
  allSelected: boolean
  noneSelected: boolean
  searchQuery: string
  onSearchChange: (query: string) => void
  isExporting: boolean
  isExportingPdf: boolean
  canExport: boolean
  onToggleOrganization: (organizationId: string) => void
  onSelectAll: () => void
  onClearAll: () => void
  onResetFilters: () => void
  onExportExcel: () => void
  onExportPdf: () => void
  onPrintReport: () => void
}

/**
 * Compact report toolbar for organization filtering, filter reset, and
 * report export/print actions.
 */
export function ReportToolbar({
  organizations,
  selectedIdSet,
  selectedCount,
  totalCount,
  isFiltered,
  allSelected,
  noneSelected,
  searchQuery,
  onSearchChange,
  isExporting,
  isExportingPdf,
  canExport,
  onToggleOrganization,
  onSelectAll,
  onClearAll,
  onResetFilters,
  onExportExcel,
  onExportPdf,
  onPrintReport,
}: ReportToolbarProps) {
  const canReset = isFiltered || searchQuery.trim().length > 0

  return (
    <section
      aria-label="Report Controls"
      className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="flex flex-wrap items-center gap-3">
        <OrganizationFilter
          organizations={organizations}
          selectedIdSet={selectedIdSet}
          selectedCount={selectedCount}
          totalCount={totalCount}
          allSelected={allSelected}
          noneSelected={noneSelected}
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          onToggleOrganization={onToggleOrganization}
          onSelectAll={onSelectAll}
          onClearAll={onClearAll}
        />

        <span className="py-2 text-xs text-slate-600 sm:text-sm">
          Showing{' '}
          <span className="font-semibold text-slate-900">{selectedCount}</span>{' '}
          of <span className="font-semibold text-slate-900">{totalCount}</span>{' '}
          organizations
        </span>

        <button
          type="button"
          onClick={onResetFilters}
          disabled={!canReset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Filters
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onExportExcel}
          disabled={!canExport || noneSelected || isExporting}
          aria-busy={isExporting}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 sm:text-sm"
        >
          {isExporting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          <span>{isExporting ? 'Exporting...' : 'Export Excel'}</span>
        </button>

        <button
          type="button"
          onClick={onExportPdf}
          disabled={!canExport || noneSelected || isExportingPdf}
          aria-busy={isExportingPdf}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
        >
          {isExportingPdf ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
          ) : (
            <FileText className="h-4 w-4 text-slate-600" />
          )}
          <span>{isExportingPdf ? 'Exporting PDF...' : 'Export PDF'}</span>
        </button>

        <button
          type="button"
          onClick={onPrintReport}
          disabled={!canExport || noneSelected}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
        >
          <Printer className="h-4 w-4 text-slate-600" />
          <span>Print Report</span>
        </button>
      </div>
    </section>
  )
}
