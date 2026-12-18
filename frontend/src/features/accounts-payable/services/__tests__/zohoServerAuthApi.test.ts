import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearCallbackErrorFromUrl,
  describeRenewalErrorCode,
  disconnectZohoServerAuth,
  fetchZohoServerAuthStatus,
  navigateToZohoServerConnect,
  readCallbackErrorFromUrl,
} from '../zohoServerAuthApi'

describe('fetchZohoServerAuthStatus', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the status payload on success, with credentials included', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            connected: true,
            provider: 'zoho-server-oauth',
            accessTokenExpiresAt: '2026-01-01T00:00:00.000Z',
            autoRenewalAvailable: true,
            renewalStatus: 'idle',
            lastSuccessfulRenewalAt: null,
            reconnectRequired: false,
            renewalErrorCode: null,
          },
        }),
        { status: 200 },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const status = await fetchZohoServerAuthStatus()

    expect(status.connected).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/zoho/status',
      expect.objectContaining({ credentials: 'include' }),
    )
  })

  it('throws using the backend error message on a failure envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ success: false, error: { code: 'x', message: 'backend down' } }),
          { status: 500 },
        ),
      ),
    )

    await expect(fetchZohoServerAuthStatus()).rejects.toThrow('backend down')
  })

  it('throws on a malformed (non-JSON) response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json', { status: 200 })))
    await expect(fetchZohoServerAuthStatus()).rejects.toThrow()
  })
})

describe('disconnectZohoServerAuth', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs with credentials included', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { disconnected: true, zohoRevoked: false } }), {
        status: 200,
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await disconnectZohoServerAuth()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/zoho/disconnect',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    )
  })
})

describe('navigateToZohoServerConnect', () => {
  it('performs a top-level navigation to the backend connect endpoint', () => {
    const assignSpy = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign: assignSpy })

    navigateToZohoServerConnect()

    expect(assignSpy).toHaveBeenCalledWith('/api/auth/zoho/connect')
    vi.unstubAllGlobals()
  })
})

describe('describeRenewalErrorCode', () => {
  it('returns null for a null code', () => {
    expect(describeRenewalErrorCode(null)).toBeNull()
  })

  it('maps a known permanent code to a reconnect-oriented message', () => {
    expect(describeRenewalErrorCode('invalid_refresh_token')).toMatch(/reconnect/i)
  })

  it('maps a known temporary code to a retry-oriented message, never a raw/sensitive value', () => {
    const message = describeRenewalErrorCode('network_error')
    expect(message).toMatch(/retrying/i)
    expect(message).not.toMatch(/token|secret/i)
  })

  it('falls back to a generic safe message for an unrecognized code', () => {
    expect(describeRenewalErrorCode('some_future_code')).toBe(
      'Temporarily unable to refresh the Zoho Books session.',
    )
  })
})

describe('readCallbackErrorFromUrl / clearCallbackErrorFromUrl', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', 'http://localhost:5199/')
  })

  it('returns null when no error query param is present', () => {
    expect(readCallbackErrorFromUrl()).toBeNull()
  })

  it('maps a known error code to a human-readable message', () => {
    window.history.replaceState({}, '', 'http://localhost:5199/?zohoAuthError=access_denied')
    expect(readCallbackErrorFromUrl()).toMatch(/denied/i)
  })

  it('falls back to a generic message for an unknown error code', () => {
    window.history.replaceState({}, '', 'http://localhost:5199/?zohoAuthError=something_else')
    expect(readCallbackErrorFromUrl()).toBe('Authentication with Zoho Books failed.')
  })

  it('clearCallbackErrorFromUrl removes the param without touching the rest of the URL', () => {
    window.history.replaceState(
      {},
      '',
      'http://localhost:5199/?foo=bar&zohoAuthError=access_denied',
    )
    clearCallbackErrorFromUrl()
    expect(window.location.search).toBe('?foo=bar')
  })
})
