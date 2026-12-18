export const SUPPORTED_REFRESH_INTERVALS_MINUTES = [5, 15, 30, 60] as const

export type RefreshIntervalMinutes =
  (typeof SUPPORTED_REFRESH_INTERVALS_MINUTES)[number]

/**
 * Non-sensitive user preferences for automatic data synchronization.
 *
 * The previous `balanceFetchEnabled` diagnostic toggle (gating a
 * browser-side balance retrieval retry around a CORS block) is retired as
 * of Phase 9.5: backend integration resolves that limitation entirely, so
 * there is no longer a client-selectable balance source. A persisted
 * payload still carrying that field is simply ignored by
 * `parseDataSyncSettings` — it never blocks normal report retrieval.
 */
export interface DataSyncSettings {
  autoRefreshEnabled: boolean
  refreshIntervalMinutes: RefreshIntervalMinutes
}

export const DEFAULT_DATA_SYNC_SETTINGS: DataSyncSettings = {
  autoRefreshEnabled: true,
  refreshIntervalMinutes: 15,
}

