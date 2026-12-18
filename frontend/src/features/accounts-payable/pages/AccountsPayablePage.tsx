import { useMemo, useState } from 'react'
import {
  AccountsPayableTable,
  DataSyncSettings,
  DataSyncStatus,
  NotConnectedState,
  PrintableAccountsPayableReport,
  ReportEmptyState,
  ReportErrorState,
  ReportHeader,
  ReportLoadingState,
  ReportStatus,
  ReportToolbar,
  StaleDataNotice,
  SummaryCards,
  ZohoConnectionPanel,
} from '../components'
import {
  useAccountsPayableReport,
  useDataSyncSettings,
  useOrganizationFilter,
  useServerZohoAuth,
} from '../hooks'
import type { ConsolidatedAccountsPayableReport } from '../types'
import { buildConsolidatedSummary } from '../utils/accountsPayableCalculations'
import { exportAccountsPayableExcel } from '../utils/exportAccountsPayableExcel'
import { exportAccountsPayablePdf } from '../utils/exportAccountsPayablePdf'

const DATA_SOURCE_LABEL = 'Zoho Books (Live)'

/**
 * Accounts Payable Dashboard page. Authentication runs through the
 * backend's Server-based Zoho OAuth session (Phase 9.2/9.3); the
 * consolidated report itself is retrieved through that authenticated
 * session via the backend's live Zoho Books integration (Phase 9.4). This
 * restores the full report dashboard (Phase 9.5) — filtering, search,
 * date-range notice, exports, print, and sync settings — on top of that
 * live data. No mock or fabricated data is ever shown in its place.
 */
export function AccountsPayablePage() {
  const auth = useServerZohoAuth()
  const { settings, setAutoRefreshEnabled, setRefreshIntervalMinutes } =
    useDataSyncSettings()
  const [searchQuery, setSearchQuery] = useState('')
  const [isExportingExcel, setIsExportingExcel] = useState(false)
  const [isExportingPdf, setIsExportingPdf] = useState(false)

  const reportQuery = useAccountsPayableReport({
    syncSettings: settings,
    enabled: auth.isConnected,
  })

  const report = reportQuery.data
  const organizations = useMemo(() => report?.organizations ?? [], [report])
  const filter = useOrganizationFilter(organizations)

  // The authoritative full-report summary and the locally recalculated
  // selected-subset summary are kept clearly distinct: the table and
  // summary cards below always say which one they are showing, and the
  // full report's own warnings (from `report`, not `filteredReport`) are
  // never hidden just because the current selection happens to be complete.
  const filteredReport: ConsolidatedAccountsPayableReport | null = useMemo(() => {
    if (!report) return null
    if (!filter.isFiltered) return report
    const filteredSummary = buildConsolidatedSummary(filter.filteredOrganizations)
    return {
      ...report,
      organizations: filter.filteredOrganizations,
      summary: filteredSummary,
      isComplete: filteredSummary.isComplete,
    }
  }, [report, filter.isFiltered, filter.filteredOrganizations])

  // A background refetch failure while a previous successful report is
  // still cached is shown as "stale data", never as a hard error screen —
  // the last successfully retrieved report stays on screen with its
  // original `generatedAt` timestamp intact.
  const isStaleData = reportQuery.isError && report !== undefined
  const staleDataMessage = reportQuery.error?.message

  async function handleExportExcel() {
    if (!filteredReport) return
    setIsExportingExcel(true)
    try {
      await exportAccountsPayableExcel({
        report: filteredReport,
        totalAvailableOrganizations: organizations.length,
        dataSourceLabel: DATA_SOURCE_LABEL,
        isStaleData,
        staleDataMessage,
      })
    } finally {
      setIsExportingExcel(false)
    }
  }

  async function handleExportPdf() {
    if (!filteredReport) return
    setIsExportingPdf(true)
    try {
      await exportAccountsPayablePdf({
        report: filteredReport,
        totalAvailableOrganizations: organizations.length,
        dataSourceLabel: DATA_SOURCE_LABEL,
        isStaleData,
        staleDataMessage,
      })
    } finally {
      setIsExportingPdf(false)
    }
  }

  function handlePrintReport() {
    window.print()
  }

  function handleResetFilters() {
    filter.resetFilters()
    setSearchQuery('')
  }

  return (
    <div className="no-print min-h-screen bg-slate-50 text-slate-900">
      <ReportHeader
        dataSourceLabel={DATA_SOURCE_LABEL}
        generatedAt={report?.generatedAt ?? null}
        isRefreshing={reportQuery.isFetching}
        onRefresh={auth.isConnected ? () => void reportQuery.refetch() : undefined}
        authPanel={
          <ZohoConnectionPanel
            status={auth.status}
            errorMessage={auth.errorMessage}
            onConnect={auth.connect}
            onDisconnect={auth.disconnect}
          />
        }
        syncControls={
          auth.isConnected ? (
            <DataSyncSettings
              settings={settings}
              onAutoRefreshChange={setAutoRefreshEnabled}
              onIntervalChange={setRefreshIntervalMinutes}
            />
          ) : undefined
        }
      />

      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {!auth.isConnected && <NotConnectedState onConnect={auth.connect} />}

        {auth.isConnected && reportQuery.isPending && <ReportLoadingState />}

        {auth.isConnected && reportQuery.isError && report === undefined && (
          <ReportErrorState
            message={reportQuery.error?.message}
            onRetry={() => void reportQuery.refetch()}
          />
        )}

        {auth.isConnected && report && (
          <>
            {isStaleData && (
              <StaleDataNotice
                message={staleDataMessage}
                isRetrying={reportQuery.isFetching}
                onRetry={() => void reportQuery.refetch()}
              />
            )}

            <ReportStatus summary={report.summary} warnings={report.warnings} />

            {organizations.length === 0 ? (
              <ReportEmptyState />
            ) : (
              <>
                <DataSyncStatus
                  settings={settings}
                  lastSuccessfulTimestampMs={
                    reportQuery.dataUpdatedAt > 0 ? reportQuery.dataUpdatedAt : null
                  }
                  isFetching={reportQuery.isFetching}
                  isRefreshError={reportQuery.isError}
                />

                <ReportToolbar
                  organizations={organizations}
                  selectedIdSet={filter.selectedIdSet}
                  selectedCount={filter.selectedCount}
                  totalCount={filter.totalCount}
                  isFiltered={filter.isFiltered}
                  allSelected={filter.allSelected}
                  noneSelected={filter.noneSelected}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  isExporting={isExportingExcel}
                  isExportingPdf={isExportingPdf}
                  canExport={filteredReport !== null}
                  onToggleOrganization={filter.toggleOrganization}
                  onSelectAll={filter.selectAll}
                  onClearAll={filter.clearAll}
                  onResetFilters={handleResetFilters}
                  onExportExcel={() => void handleExportExcel()}
                  onExportPdf={() => void handleExportPdf()}
                  onPrintReport={handlePrintReport}
                />

                {filteredReport && (
                  <SummaryCards
                    summary={filteredReport.summary}
                    isFiltered={filter.isFiltered}
                    totalAvailableOrganizations={organizations.length}
                    fullReportTotal={report.summary.total}
                    fullReportCurrency={report.summary.reportingCurrency}
                  />
                )}

                {filteredReport && <AccountsPayableTable report={filteredReport} />}
              </>
            )}
          </>
        )}
      </main>

      {auth.isConnected && filteredReport && (
        <PrintableAccountsPayableReport
          report={filteredReport}
          totalAvailableOrganizations={organizations.length}
          dataSourceLabel={DATA_SOURCE_LABEL}
          isStaleData={isStaleData}
          staleDataMessage={staleDataMessage}
        />
      )}
    </div>
  )
}
