import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppEnv } from '../types/env.types.js'
import { SessionStore } from '../services/sessionStore.js'
import {
  DEFAULT_RENEWAL_COOLDOWN_MS,
  RENEWAL_THRESHOLD_MS,
  ZohoTokenManager,
} from '../services/zohoTokenManager.js'

const ENV: AppEnv = {
  port: 3001,
  nodeEnv: 'test',
  frontendOrigin: 'http://localhost:5199',
  zoho: {
    clientId: 'real-client-id',
    clientSecret: 'real-client-secret',
    redirectUri: 'http://localhost:5199/oauthCallback',
    authorizationEndpoint: 'https://accounts.zoho.com/oauth/v2/auth',
    tokenEndpoint: 'https://accounts.zoho.com/oauth/v2/token',
    scope: 'ZohoBooks.settings.READ,ZohoBooks.accountants.READ',
  },
  sessionSecret: 'a'.repeat(40),
}

function withMockedFetch<T>(impl: typeof fetch, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch
  globalThis.fetch = impl
  return run().finally(() => {
    globalThis.fetch = original
  })
}

function tokenResponse(overrides: Record<string, unknown> = {}, status = 200): Response {
  return new Response(
    JSON.stringify({
      access_token: 'renewed-access',
      api_domain: 'https://www.zohoapis.com',
      expires_in: 3600,
      ...overrides,
    }),
    { status },
  )
}

test('a valid access token outside the renewal threshold is returned without calling Zoho', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'still-valid',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + RENEWAL_THRESHOLD_MS + 60_000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  let fetchCalled = false
  const result = await withMockedFetch(
    (async () => {
      fetchCalled = true
      return tokenResponse()
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(fetchCalled, false)
  assert.equal(result.ok, true)
  if (!result.ok) throw new Error('unreachable')
  assert.equal(result.accessToken, 'still-valid')
  assert.equal(result.renewed, false)
})

test('an access token within the 300s renewal threshold is proactively renewed', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'about-to-expire',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + RENEWAL_THRESHOLD_MS - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  const result = await withMockedFetch(
    (async () => tokenResponse()) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(result.ok, true)
  if (!result.ok) throw new Error('unreachable')
  assert.equal(result.accessToken, 'renewed-access')
  assert.equal(result.renewed, true)
  assert.equal(store.get(record.id)?.zoho?.accessToken, 'renewed-access')
})

test('an already-expired access token is renewed successfully', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  const result = await withMockedFetch(
    (async () => tokenResponse()) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(result.ok, true)
  if (!result.ok) throw new Error('unreachable')
  assert.equal(result.renewed, true)
})

test('a missing refresh token: a still-valid token near expiry is used as-is; an expired one fails explicitly', async () => {
  const store = new SessionStore()
  const nearExpiry = store.create()
  store.setZohoTokens(nearExpiry.id, {
    accessToken: 'near-expiry',
    refreshToken: null,
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 1000,
  })
  const expired = store.create()
  store.setZohoTokens(expired.id, {
    accessToken: 'expired',
    refreshToken: null,
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  const nearResult = await manager.getValidAccessToken(nearExpiry.id)
  assert.equal(nearResult.ok, true)
  if (!nearResult.ok) throw new Error('unreachable')
  assert.equal(nearResult.renewed, false)

  const expiredResult = await manager.getValidAccessToken(expired.id)
  assert.equal(expiredResult.ok, false)
  if (expiredResult.ok) throw new Error('unreachable')
  assert.equal(expiredResult.code, 'missing_refresh_token')
  assert.equal(expiredResult.permanent, true)
})

test('a temporary renewal failure with a still-valid access token continues using that token', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'still-valid-but-near-expiry',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  const result = await withMockedFetch(
    (async () => {
      throw new TypeError('network down')
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(result.ok, true)
  if (!result.ok) throw new Error('unreachable')
  assert.equal(result.accessToken, 'still-valid-but-near-expiry')
  assert.equal(result.renewed, false)
})

test('a temporary renewal failure with an expired access token returns a safe temporary error, not permanent', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  const result = await withMockedFetch(
    (async () => {
      throw new TypeError('network down')
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(result.ok, false)
  if (result.ok) throw new Error('unreachable')
  assert.equal(result.code, 'network_error')
  assert.equal(result.permanent, false)
  assert.equal(store.get(record.id)?.renewalDisabled, false)
})

test('a permanent renewal failure (revoked refresh token) disables further automatic attempts', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'revoked-refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  let callCount = 0
  const result = await withMockedFetch(
    (async () => {
      callCount += 1
      return new Response(JSON.stringify({ error: 'invalid_code' }), { status: 400 })
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(result.ok, false)
  if (result.ok) throw new Error('unreachable')
  assert.equal(result.code, 'invalid_refresh_token')
  assert.equal(result.permanent, true)
  assert.equal(store.get(record.id)?.renewalDisabled, true)
  assert.equal(callCount, 1)

  // A subsequent call must not retry Zoho again for a session already
  // marked permanently disabled.
  await manager.getValidAccessToken(record.id)
  assert.equal(callCount, 1)
})

test('retry/cooldown: a second call shortly after a temporary failure does not call Zoho again', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  let callCount = 0
  await withMockedFetch(
    (async () => {
      callCount += 1
      throw new TypeError('network down')
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )
  assert.equal(callCount, 1)

  const secondResult = await withMockedFetch(
    (async () => {
      callCount += 1
      throw new TypeError('network down')
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(callCount, 1, 'the second attempt should be blocked by the cooldown, not re-call Zoho')
  assert.equal(secondResult.ok, false)
  if (secondResult.ok) throw new Error('unreachable')
  assert.equal(secondResult.code, 'cooldown_active')
  assert.ok((secondResult.retryAfterMs ?? 0) <= DEFAULT_RENEWAL_COOLDOWN_MS)
})

test('concurrent requests for the same session produce exactly one refresh exchange', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  let callCount = 0
  const results = await withMockedFetch(
    (async () => {
      callCount += 1
      await new Promise((resolve) => setTimeout(resolve, 10))
      return tokenResponse()
    }) as typeof fetch,
    () =>
      Promise.all([
        manager.getValidAccessToken(record.id),
        manager.getValidAccessToken(record.id),
        manager.getValidAccessToken(record.id),
      ]),
  )

  assert.equal(callCount, 1)
  for (const result of results) {
    assert.equal(result.ok, true)
    if (!result.ok) throw new Error('unreachable')
    assert.equal(result.accessToken, 'renewed-access')
  }
})

test('different sessions renew independently (no global lock)', async () => {
  const store = new SessionStore()
  const a = store.create()
  const b = store.create()
  for (const record of [a, b]) {
    store.setZohoTokens(record.id, {
      accessToken: `expired-${record.id}`,
      refreshToken: 'refresh',
      apiDomain: 'https://www.zohoapis.com',
      accessTokenExpiresAt: Date.now() - 1000,
    })
  }
  const manager = new ZohoTokenManager(ENV, store)

  const callOrder: string[] = []
  const results = await withMockedFetch(
    (async (_input, init) => {
      const body = String(init?.body ?? '')
      const refreshToken = new URLSearchParams(body).get('refresh_token')
      callOrder.push(refreshToken ?? 'unknown')
      return tokenResponse({ access_token: `renewed-for-${refreshToken}` })
    }) as typeof fetch,
    () => Promise.all([manager.getValidAccessToken(a.id), manager.getValidAccessToken(b.id)]),
  )

  assert.equal(callOrder.length, 2)
  for (const result of results) {
    assert.equal(result.ok, true)
  }
})

test('a failed in-flight refresh is removed from the registry so a later retry is possible', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  await withMockedFetch(
    (async () => {
      throw new TypeError('network down')
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  // Simulate the cooldown having elapsed.
  const cooldowns = (manager as unknown as { cooldowns: Map<string, { until: number }> }).cooldowns
  cooldowns.set(record.id, { until: Date.now() - 1 })

  const retryResult = await withMockedFetch(
    (async () => tokenResponse()) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(retryResult.ok, true)
  if (!retryResult.ok) throw new Error('unreachable')
  assert.equal(retryResult.renewed, true)
})

test('session lifecycle: disconnect during renewal discards the renewed tokens', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  const result = await withMockedFetch(
    (async () => {
      // Simulate disconnect happening while the Zoho request is in flight.
      store.destroy(record.id)
      return tokenResponse()
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(result.ok, false)
  if (result.ok) throw new Error('unreachable')
  assert.equal(result.code, 'no_session')
  assert.equal(store.get(record.id), null)
})

test('session lifecycle: session replacement (regenerate) during renewal cannot be overwritten by the stale renewal', async () => {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  let fresh: ReturnType<SessionStore['regenerate']> | undefined
  const result = await withMockedFetch(
    (async () => {
      // A new OAuth authorization regenerates the session mid-flight.
      fresh = store.regenerate(record.id)
      store.setZohoTokens(fresh.id, {
        accessToken: 'brand-new-session-token',
        refreshToken: 'new-refresh',
        apiDomain: 'https://www.zohoapis.com',
        accessTokenExpiresAt: Date.now() + 3600_000,
      })
      return tokenResponse({ access_token: 'stale-renewed-token' })
    }) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(result.ok, false)
  if (result.ok) throw new Error('unreachable')
  assert.equal(result.code, 'no_session')
  // The new session's own token must survive untouched by the stale renewal.
  assert.equal(store.get(fresh!.id)?.zoho?.accessToken, 'brand-new-session-token')
})

test('a successful renewal does not extend the session TTL (createdAt is unchanged)', async () => {
  const store = new SessionStore()
  const record = store.create()
  const originalCreatedAt = record.createdAt
  store.setZohoTokens(record.id, {
    accessToken: 'expired',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() - 1000,
  })
  const manager = new ZohoTokenManager(ENV, store)

  await withMockedFetch(
    (async () => tokenResponse()) as typeof fetch,
    () => manager.getValidAccessToken(record.id),
  )

  assert.equal(store.get(record.id)?.createdAt, originalCreatedAt)
})
