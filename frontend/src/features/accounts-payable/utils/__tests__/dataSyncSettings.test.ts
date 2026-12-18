import { describe, expect, it } from 'vitest'
import { DEFAULT_DATA_SYNC_SETTINGS } from '../../types'
import {
  getRefetchIntervalMs,
  isSupportedRefreshInterval,
  parseDataSyncSettings,
} from '../dataSyncSettings'

describe('parseDataSyncSettings', () => {
  it('returns defaults when raw is null', () => {
    expect(parseDataSyncSettings(null)).toEqual(DEFAULT_DATA_SYNC_SETTINGS)
  })

  it('returns defaults when the payload is corrupted JSON', () => {
    expect(parseDataSyncSettings('{not json')).toEqual(
      DEFAULT_DATA_SYNC_SETTINGS,
    )
  })

  it('falls back to the default refresh interval for an unsupported value', () => {
    const result = parseDataSyncSettings(
      JSON.stringify({ autoRefreshEnabled: true, refreshIntervalMinutes: 7 }),
    )
    expect(result.refreshIntervalMinutes).toBe(
      DEFAULT_DATA_SYNC_SETTINGS.refreshIntervalMinutes,
    )
  })

  it('parses a valid persisted payload', () => {
    const result = parseDataSyncSettings(
      JSON.stringify({ autoRefreshEnabled: false, refreshIntervalMinutes: 30 }),
    )
    expect(result).toEqual({
      autoRefreshEnabled: false,
      refreshIntervalMinutes: 30,
    })
  })

  it('ignores a retired balanceFetchEnabled field from an older persisted payload rather than failing or blocking retrieval', () => {
    const result = parseDataSyncSettings(
      JSON.stringify({
        autoRefreshEnabled: true,
        refreshIntervalMinutes: 15,
        balanceFetchEnabled: false,
      }),
    )
    expect(result).toEqual({
      autoRefreshEnabled: true,
      refreshIntervalMinutes: 15,
    })
    expect('balanceFetchEnabled' in result).toBe(false)
  })
})

describe('isSupportedRefreshInterval', () => {
  it('accepts 5, 15, 30, 60 and rejects anything else', () => {
    expect(isSupportedRefreshInterval(15)).toBe(true)
    expect(isSupportedRefreshInterval(20)).toBe(false)
    expect(isSupportedRefreshInterval('15')).toBe(false)
  })
})

describe('getRefetchIntervalMs', () => {
  it('returns false when autoRefreshEnabled is false', () => {
    expect(
      getRefetchIntervalMs({
        autoRefreshEnabled: false,
        refreshIntervalMinutes: 15,
      }),
    ).toBe(false)
  })

  it('converts minutes to milliseconds when enabled', () => {
    expect(
      getRefetchIntervalMs({
        autoRefreshEnabled: true,
        refreshIntervalMinutes: 5,
      }),
    ).toBe(5 * 60_000)
  })
})
