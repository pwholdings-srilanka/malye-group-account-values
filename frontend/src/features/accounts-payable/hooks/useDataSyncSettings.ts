import { useCallback, useState } from 'react'
import type { DataSyncSettings, RefreshIntervalMinutes } from '../types'
import {
  isSupportedRefreshInterval,
  loadDataSyncSettings,
  saveDataSyncSettings,
} from '../utils/dataSyncSettings'

export interface UseDataSyncSettingsResult {
  settings: DataSyncSettings
  setAutoRefreshEnabled: (enabled: boolean) => void
  setRefreshIntervalMinutes: (minutes: RefreshIntervalMinutes) => void
}

/**
 * Manages persisted automatic data synchronization preferences.
 */
export function useDataSyncSettings(): UseDataSyncSettingsResult {
  const [settings, setSettings] = useState<DataSyncSettings>(() =>
    loadDataSyncSettings(),
  )

  const setAutoRefreshEnabled = useCallback((enabled: boolean) => {
    setSettings((prev) => {
      const next: DataSyncSettings = {
        ...prev,
        autoRefreshEnabled: enabled,
      }
      saveDataSyncSettings(next)
      return next
    })
  }, [])

  const setRefreshIntervalMinutes = useCallback(
    (minutes: RefreshIntervalMinutes) => {
      if (!isSupportedRefreshInterval(minutes)) {
        return
      }
      setSettings((prev) => {
        const next: DataSyncSettings = {
          ...prev,
          refreshIntervalMinutes: minutes,
        }
        saveDataSyncSettings(next)
        return next
      })
    },
    [],
  )

  return {
    settings,
    setAutoRefreshEnabled,
    setRefreshIntervalMinutes,
  }
}
