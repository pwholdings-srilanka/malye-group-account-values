import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useServerZohoAuth } from '../useServerZohoAuth'
import { accountsPayableKeys } from '../useAccountsPayableReport'
import type { ZohoServerAuthStatus } from '../../services/zohoServerAuthApi'

function statusResponse(data: ZohoServerAuthStatus): Response {
  return new Response(JSON.stringify({ success: true, data }), { status: 200 })
}

const BASE_STATUS: ZohoServerAuthStatus = {
  connected: false,
  provider: 'zoho-server-oauth',
  accessTokenExpiresAt: null,
  autoRenewalAvailable: false,
  renewalStatus: 'idle',
  lastSuccessfulRenewalAt: null,
  reconnectRequired: false,
  renewalErrorCode: null,
}

describe('useServerZohoAuth', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', 'http://localhost:5199/')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function wrapperFor(queryClient: QueryClient) {
    return function Wrapper({ children }: { children: ReactNode }) {
      return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    }
  }

  function renderWithStatus(data: ZohoServerAuthStatus) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(data)))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return {
      queryClient,
      ...renderHook(() => useServerZohoAuth(), { wrapper: wrapperFor(queryClient) }),
    }
  }

  it('reports disconnected once the backend confirms no session', async () => {
    const { result } = renderWithStatus(BASE_STATUS)
    await waitFor(() => expect(result.current.status).toBe('disconnected'))
    expect(result.current.isConnected).toBe(false)
  })

  it('reports connected once the backend confirms a valid session', async () => {
    const { result } = renderWithStatus({
      ...BASE_STATUS,
      connected: true,
      accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
      autoRenewalAvailable: true,
    })
    await waitFor(() => expect(result.current.status).toBe('connected'))
    expect(result.current.isConnected).toBe(true)
  })

  it('remains connected after the backend reports it proactively renewed the token', async () => {
    const { result } = renderWithStatus({
      ...BASE_STATUS,
      connected: true,
      accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
      autoRenewalAvailable: true,
      renewalStatus: 'renewed',
      lastSuccessfulRenewalAt: '2026-01-01T00:00:00.000Z',
    })
    await waitFor(() => expect(result.current.status).toBe('connected'))
    expect(result.current.isConnected).toBe(true)
  })

  it('reports reconnect-required (permanent failure) when the backend says so', async () => {
    const { result } = renderWithStatus({
      ...BASE_STATUS,
      accessTokenExpiresAt: '2000-01-01T00:00:00.000Z',
      reconnectRequired: true,
      renewalStatus: 'failed_permanent',
      renewalErrorCode: 'invalid_refresh_token',
    })
    await waitFor(() => expect(result.current.status).toBe('reconnect-required'))
    expect(result.current.isConnected).toBe(false)
    expect(result.current.errorMessage).toMatch(/reconnect/i)
  })

  it('does NOT report reconnect-required for a temporary renewal failure — shows a transient "renewing" state instead', async () => {
    const { result } = renderWithStatus({
      ...BASE_STATUS,
      reconnectRequired: false,
      renewalStatus: 'failed_temporary',
      renewalErrorCode: 'network_error',
    })
    await waitFor(() => expect(result.current.status).toBe('renewing'))
    expect(result.current.isConnected).toBe(false)
    expect(result.current.errorMessage).not.toMatch(/reconnect/i)
  })

  it('reports an error state when the backend is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network error')))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useServerZohoAuth(), { wrapper: wrapperFor(queryClient) })

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.isConnected).toBe(false)
  })

  it('surfaces a denied-consent callback error from the URL on first render', async () => {
    window.history.replaceState({}, '', 'http://localhost:5199/?zohoAuthError=access_denied')
    const { result } = renderWithStatus(BASE_STATUS)

    await waitFor(() => expect(result.current.errorMessage).toMatch(/denied/i))
    expect(window.location.search).toBe('')
  })

  it('connect() performs a top-level navigation rather than a fetch', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(BASE_STATUS)))
    const assignSpy = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign: assignSpy })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useServerZohoAuth(), { wrapper: wrapperFor(queryClient) })

    act(() => {
      result.current.connect()
    })

    expect(assignSpy).toHaveBeenCalledWith('/api/auth/zoho/connect')
  })

  it('disconnect() clears the connected state', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        statusResponse({
          ...BASE_STATUS,
          connected: true,
          accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { disconnected: true, zohoRevoked: false } }), {
          status: 200,
        }),
      )
      .mockResolvedValue(statusResponse(BASE_STATUS))
    vi.stubGlobal('fetch', fetchMock)

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useServerZohoAuth(), { wrapper: wrapperFor(queryClient) })

    await waitFor(() => expect(result.current.status).toBe('connected'))

    await act(async () => {
      result.current.disconnect()
      await Promise.resolve()
    })

    await waitFor(() => expect(result.current.status).toBe('disconnected'))
    expect(result.current.isConnected).toBe(false)
  })

  it('disconnect() cancels and removes any cached Accounts Payable report data', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        statusResponse({
          ...BASE_STATUS,
          connected: true,
          accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { disconnected: true, zohoRevoked: false } }), {
          status: 200,
        }),
      )
      .mockResolvedValue(statusResponse(BASE_STATUS))
    vi.stubGlobal('fetch', fetchMock)

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(accountsPayableKeys.consolidatedReport(), {
      accountName: 'Accounts Payable',
      organizations: [],
    })
    expect(queryClient.getQueryData(accountsPayableKeys.consolidatedReport())).toBeDefined()

    const { result } = renderHook(() => useServerZohoAuth(), { wrapper: wrapperFor(queryClient) })
    await waitFor(() => expect(result.current.status).toBe('connected'))

    await act(async () => {
      result.current.disconnect()
      await Promise.resolve()
    })

    expect(queryClient.getQueryData(accountsPayableKeys.consolidatedReport())).toBeUndefined()
  })

  it('a stale in-flight status response cannot restore the connected state after disconnect', async () => {
    let resolveStaleStatus: ((response: Response) => void) | undefined
    const staleStatusPromise = new Promise<Response>((resolve) => {
      resolveStaleStatus = resolve
    })

    const fetchMock = vi
      .fn()
      // Initial status fetch on mount: intentionally left pending until after disconnect.
      .mockImplementationOnce(() => staleStatusPromise)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { disconnected: true, zohoRevoked: false } }), {
          status: 200,
        }),
      )
      .mockResolvedValue(statusResponse(BASE_STATUS))
    vi.stubGlobal('fetch', fetchMock)

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useServerZohoAuth(), { wrapper: wrapperFor(queryClient) })

    await act(async () => {
      result.current.disconnect()
      await Promise.resolve()
    })

    // The stale request (started before disconnect) now resolves as "connected".
    resolveStaleStatus?.(
      statusResponse({
        ...BASE_STATUS,
        connected: true,
        accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
      }),
    )

    await waitFor(() => expect(result.current.status).toBe('disconnected'))
    expect(result.current.isConnected).toBe(false)
  })
})
