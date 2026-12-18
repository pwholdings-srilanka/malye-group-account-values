import { Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  SUPPORTED_REFRESH_INTERVALS_MINUTES,
  type DataSyncSettings as DataSyncSettingsType,
  type RefreshIntervalMinutes,
} from '../types'

interface DataSyncSettingsProps {
  settings: DataSyncSettingsType
  onAutoRefreshChange: (enabled: boolean) => void
  onIntervalChange: (minutes: RefreshIntervalMinutes) => void
}

/**
 * Compact popover for configuring automatic data synchronization preferences.
 */
export function DataSyncSettings({
  settings,
  onAutoRefreshChange,
  onIntervalChange,
}: DataSyncSettingsProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isOpen) {
      return
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
      >
        <Settings className="h-3.5 w-3.5 text-slate-600" />
        <span>Sync Settings</span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Data Synchronization Settings"
          className="absolute right-0 z-30 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-4 shadow-lg"
        >
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Data Synchronization
          </h2>

          <div className="mt-3 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-800">
                  Automatic Refresh
                </p>
                <p className="text-xs text-slate-500">
                  {settings.autoRefreshEnabled ? 'Enabled' : 'Disabled'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoRefreshEnabled}
                aria-label="Toggle Automatic Refresh"
                onClick={() =>
                  onAutoRefreshChange(!settings.autoRefreshEnabled)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 ${
                  settings.autoRefreshEnabled ? 'bg-blue-700' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    settings.autoRefreshEnabled
                      ? 'translate-x-5'
                      : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="ap-refresh-interval"
                className="text-xs font-medium text-slate-700"
              >
                Refresh Interval
              </label>
              <select
                id="ap-refresh-interval"
                value={settings.refreshIntervalMinutes}
                disabled={!settings.autoRefreshEnabled}
                onChange={(e) =>
                  onIntervalChange(
                    Number(e.target.value) as RefreshIntervalMinutes,
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 shadow-2xs focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
              >
                {SUPPORTED_REFRESH_INTERVALS_MINUTES.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    Every {minutes} minutes
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
