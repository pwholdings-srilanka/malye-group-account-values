import {
  DEFAULT_DATA_SYNC_SETTINGS,
  SUPPORTED_REFRESH_INTERVALS_MINUTES,
  type DataSyncSettings,
  type RefreshIntervalMinutes,
} from '../types'

export const DATA_SYNC_SETTINGS_STORAGE_KEY =
  'consolidated-finance-report:data-sync-settings:v1'

const ONE_MINUTE_MS = 60_000

/**
 * Type guard verifying that a value is one of the supported refresh intervals.
 */
export function isSupportedRefreshInterval(
  value: unknown,
): value is RefreshIntervalMinutes {
  return (
    typeof value === 'number' &&
    (SUPPORTED_REFRESH_INTERVALS_MINUTES as readonly number[]).includes(value)
  )
}

/**
 * Parses and validates persisted synchronization settings, falling back to defaults
 * if the payload is missing, corrupted, or contains unsupported values.
 */
export function parseDataSyncSettings(raw: string | null): DataSyncSettings {
  if (!raw) {
    return { ...DEFAULT_DATA_SYNC_SETTINGS }
  }

  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_DATA_SYNC_SETTINGS }
    }

    const candidate = parsed as Record<string, unknown>

    const autoRefreshEnabled =
      typeof candidate.autoRefreshEnabled === 'boolean'
        ? candidate.autoRefreshEnabled
        : DEFAULT_DATA_SYNC_SETTINGS.autoRefreshEnabled

    const refreshIntervalMinutes = isSupportedRefreshInterval(
      candidate.refreshIntervalMinutes,
    )
      ? candidate.refreshIntervalMinutes
      : DEFAULT_DATA_SYNC_SETTINGS.refreshIntervalMinutes

    // Any other persisted field — including a retired `balanceFetchEnabled`
    // from before Phase 9.5 — is intentionally ignored rather than parsed.
    return {
      autoRefreshEnabled,
      refreshIntervalMinutes,
    }
  } catch {
    return { ...DEFAULT_DATA_SYNC_SETTINGS }
  }
}

/**
 * Safely loads synchronization preferences from browser localStorage.
 */
export function loadDataSyncSettings(
  storage?: Pick<Storage, 'getItem'> | null,
): DataSyncSettings {
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null

    if (!targetStorage) {
      return { ...DEFAULT_DATA_SYNC_SETTINGS }
    }

    return parseDataSyncSettings(
      targetStorage.getItem(DATA_SYNC_SETTINGS_STORAGE_KEY),
    )
  } catch {
    return { ...DEFAULT_DATA_SYNC_SETTINGS }
  }
}

/**
 * Safely persists non-sensitive synchronization preferences to browser localStorage.
 */
export function saveDataSyncSettings(
  settings: DataSyncSettings,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null

    if (!targetStorage) {
      return
    }

    const payload: DataSyncSettings = {
      autoRefreshEnabled: settings.autoRefreshEnabled,
      refreshIntervalMinutes: isSupportedRefreshInterval(
        settings.refreshIntervalMinutes,
      )
        ? settings.refreshIntervalMinutes
        : DEFAULT_DATA_SYNC_SETTINGS.refreshIntervalMinutes,
    }

    targetStorage.setItem(
      DATA_SYNC_SETTINGS_STORAGE_KEY,
      JSON.stringify(payload),
    )
  } catch {
    // Ignore storage quota or security errors gracefully.
  }
}

/**
 * Converts synchronization settings into a TanStack Query `refetchInterval` value.
 */
export function getRefetchIntervalMs(
  settings: DataSyncSettings,
): number | false {
  if (!settings.autoRefreshEnabled) {
    return false
  }
  return settings.refreshIntervalMinutes * ONE_MINUTE_MS
}

/**
 * Computes an estimated next automatic refresh ISO timestamp based on the
 * last successful retrieval time.
 */
export function estimateNextRefreshTime(
  lastSuccessfulTimestampMs: number | null | undefined,
  settings: DataSyncSettings,
): string | null {
  if (
    !settings.autoRefreshEnabled ||
    !lastSuccessfulTimestampMs ||
    lastSuccessfulTimestampMs <= 0
  ) {
    return null
  }

  return new Date(
    lastSuccessfulTimestampMs + settings.refreshIntervalMinutes * ONE_MINUTE_MS,
  ).toISOString()
}

