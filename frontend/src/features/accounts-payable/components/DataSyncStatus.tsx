import { AlertTriangle, Clock, Loader2 } from 'lucide-react'
import type { DataSyncSettings } from '../types'
import { estimateNextRefreshTime } from '../utils/dataSyncSettings'
import { formatTimestamp } from '../utils/formatters'

interface DataSyncStatusProps {
  settings: DataSyncSettings
  lastSuccessfulTimestampMs: number | null
  isFetching: boolean
  isRefreshError: boolean
}

/**
 * Displays automatic synchronization status, interval, estimated next refresh,
 * and active fetching or error indicators.
 */
export function DataSyncStatus({
  settings,
  lastSuccessfulTimestampMs,
  isFetching,
  isRefreshError,
}: DataSyncStatusProps) {
  const nextRefreshIso = estimateNextRefreshTime(
    lastSuccessfulTimestampMs,
    settings,
  )

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
      <span className="inline-flex items-center gap-1.5">
        <Clock className="h-3.5 w-3.5 text-slate-400" />
        {settings.autoRefreshEnabled ? (
          <span>
            Auto Refresh:{' '}
            <strong className="font-medium text-slate-800">
              Enabled (Every {settings.refreshIntervalMinutes}m)
            </strong>
          </span>
        ) : (
          <strong className="font-medium text-slate-700">
            Auto Refresh Disabled
          </strong>
        )}
      </span>

      <span className="text-slate-300" aria-hidden="true">
        |
      </span>

      <span>
        {settings.autoRefreshEnabled ? (
          <>
            Next Refresh (Est.):{' '}
            <strong className="font-medium text-slate-800">
              {nextRefreshIso ? formatTimestamp(nextRefreshIso) : 'Pending'}
            </strong>
          </>
        ) : (
          <span>Next Refresh: Not Scheduled</span>
        )}
      </span>

      {isFetching && (
        <>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-blue-700">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Fetching Data...
          </span>
        </>
      )}

      {!isFetching && isRefreshError && (
        <>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            Sync Failed (Showing Last Successful Data)
          </span>
        </>
      )}
    </div>
  )
}
