import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppEnv } from '../types/env.types.js'
import {
  assertZohoCredentialsConfigured,
  buildAuthorizationUrl,
  exchangeCodeForTokens,
  isTrustedZohoApiDomain,
  refreshZohoAccessToken,
  ZohoCredentialsNotConfiguredError,
  ZohoTokenExchangeError,
} from '../services/zohoOAuthClient.js'
import type { ZohoTokenRecord } from '../types/session.types.js'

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

test('buildAuthorizationUrl includes all required OAuth parameters', () => {
  const url = new URL(buildAuthorizationUrl(ENV, 'the-state'))
  assert.equal(url.origin + url.pathname, 'https://accounts.zoho.com/oauth/v2/auth')
  assert.equal(url.searchParams.get('client_id'), 'real-client-id')
  assert.equal(url.searchParams.get('response_type'), 'code')
  assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost:5199/oauthCallback')
  assert.equal(
    url.searchParams.get('scope'),
    'ZohoBooks.settings.READ,ZohoBooks.accountants.READ',
  )
  assert.equal(url.searchParams.get('access_type'), 'offline')
  assert.equal(url.searchParams.get('prompt'), 'consent')
  assert.equal(url.searchParams.get('state'), 'the-state')
})

test('assertZohoCredentialsConfigured rejects placeholder values', () => {
  const placeholderEnv: AppEnv = {
    ...ENV,
    zoho: { ...ENV.zoho, clientId: 'REPLACE_WITH_SERVER_CLIENT_ID' },
  }
  assert.throws(
    () => assertZohoCredentialsConfigured(placeholderEnv),
    ZohoCredentialsNotConfiguredError,
  )
})

test('assertZohoCredentialsConfigured accepts real-looking values', () => {
  assert.doesNotThrow(() => assertZohoCredentialsConfigured(ENV))
})

test('isTrustedZohoApiDomain accepts known Zoho API hosts', () => {
  assert.equal(isTrustedZohoApiDomain('https://www.zohoapis.com'), true)
  assert.equal(isTrustedZohoApiDomain('https://www.zohoapis.eu'), true)
})

test('isTrustedZohoApiDomain rejects untrusted or malformed hosts', () => {
  assert.equal(isTrustedZohoApiDomain('https://evil.example.com'), false)
  assert.equal(isTrustedZohoApiDomain('https://zohoapis.com.evil.com'), false)
  assert.equal(isTrustedZohoApiDomain('not-a-url'), false)
  assert.equal(isTrustedZohoApiDomain('http://www.zohoapis.com'), false)
})

function withMockedFetch<T>(impl: typeof fetch, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch
  globalThis.fetch = impl
  return run().finally(() => {
    globalThis.fetch = original
  })
}

test('exchangeCodeForTokens returns a token record on a successful response', async () => {
  const tokens = await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({
          access_token: 'access-123',
          refresh_token: 'refresh-123',
          api_domain: 'https://www.zohoapis.com',
          expires_in: 3600,
        }),
        { status: 200 },
      )) as typeof fetch,
    () => exchangeCodeForTokens(ENV, 'auth-code'),
  )

  assert.equal(tokens.accessToken, 'access-123')
  assert.equal(tokens.refreshToken, 'refresh-123')
  assert.equal(tokens.apiDomain, 'https://www.zohoapis.com')
  assert.ok(tokens.accessTokenExpiresAt > Date.now())
})

test('exchangeCodeForTokens handles a missing refresh token explicitly, without pretending renewal is available', async () => {
  const tokens = await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({
          access_token: 'access-123',
          api_domain: 'https://www.zohoapis.com',
          expires_in: 3600,
        }),
        { status: 200 },
      )) as typeof fetch,
    () => exchangeCodeForTokens(ENV, 'auth-code'),
  )

  assert.equal(tokens.refreshToken, null)
})

test('exchangeCodeForTokens rejects an untrusted api_domain', async () => {
  await assert.rejects(
    withMockedFetch(
      (async () =>
        new Response(
          JSON.stringify({
            access_token: 'access-123',
            api_domain: 'https://evil.example.com',
            expires_in: 3600,
          }),
          { status: 200 },
        )) as typeof fetch,
      () => exchangeCodeForTokens(ENV, 'auth-code'),
    ),
    ZohoTokenExchangeError,
  )
})

test('exchangeCodeForTokens rejects a non-OK / error response', async () => {
  await assert.rejects(
    withMockedFetch(
      (async () =>
        new Response(JSON.stringify({ error: 'invalid_code' }), { status: 400 })) as typeof fetch,
      () => exchangeCodeForTokens(ENV, 'bad-code'),
    ),
    ZohoTokenExchangeError,
  )
})

test('exchangeCodeForTokens rejects a malformed (non-JSON) response', async () => {
  await assert.rejects(
    withMockedFetch(
      (async () => new Response('not json', { status: 200 })) as typeof fetch,
      () => exchangeCodeForTokens(ENV, 'auth-code'),
    ),
    ZohoTokenExchangeError,
  )
})

test('exchangeCodeForTokens rejects a response missing an access token', async () => {
  await assert.rejects(
    withMockedFetch(
      (async () =>
        new Response(JSON.stringify({ api_domain: 'https://www.zohoapis.com' }), {
          status: 200,
        })) as typeof fetch,
      () => exchangeCodeForTokens(ENV, 'auth-code'),
    ),
    ZohoTokenExchangeError,
  )
})

test('exchangeCodeForTokens surfaces a network error as ZohoTokenExchangeError', async () => {
  await assert.rejects(
    withMockedFetch(
      (async () => {
        throw new TypeError('fetch failed')
      }) as typeof fetch,
      () => exchangeCodeForTokens(ENV, 'auth-code'),
    ),
    ZohoTokenExchangeError,
  )
})

const CURRENT_TOKENS: ZohoTokenRecord = {
  accessToken: 'old-access',
  refreshToken: 'the-refresh-token',
  apiDomain: 'https://www.zohoapis.com',
  accessTokenExpiresAt: Date.now() - 1000,
}

test('refreshZohoAccessToken sends the documented refresh_token grant parameters', async () => {
  let capturedBody: string | undefined
  await withMockedFetch(
    (async (_input, init) => {
      capturedBody = init?.body as string
      return new Response(
        JSON.stringify({ access_token: 'new-access', api_domain: 'https://www.zohoapis.com', expires_in: 3600 }),
        { status: 200 },
      )
    }) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )

  const params = new URLSearchParams(capturedBody)
  assert.equal(params.get('grant_type'), 'refresh_token')
  assert.equal(params.get('refresh_token'), 'the-refresh-token')
  assert.equal(params.get('client_id'), 'real-client-id')
  assert.equal(params.get('client_secret'), 'real-client-secret')
})

test('refreshZohoAccessToken returns a success outcome and computes a correct expiration', async () => {
  const before = Date.now()
  const outcome = await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({ access_token: 'new-access', api_domain: 'https://www.zohoapis.com', expires_in: 3600 }),
        { status: 200 },
      )) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )

  assert.equal(outcome.ok, true)
  if (!outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.tokens.accessToken, 'new-access')
  assert.ok(outcome.tokens.accessTokenExpiresAt >= before + 3600 * 1000)
})

test('refreshZohoAccessToken preserves the existing refresh token when none is returned', async () => {
  const outcome = await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({ access_token: 'new-access', api_domain: 'https://www.zohoapis.com', expires_in: 3600 }),
        { status: 200 },
      )) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, true)
  if (!outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.tokens.refreshToken, 'the-refresh-token')
})

test('refreshZohoAccessToken stores a valid replacement refresh token when one is returned', async () => {
  const outcome = await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({
          access_token: 'new-access',
          refresh_token: 'brand-new-refresh',
          api_domain: 'https://www.zohoapis.com',
          expires_in: 3600,
        }),
        { status: 200 },
      )) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, true)
  if (!outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.tokens.refreshToken, 'brand-new-refresh')
})

test('refreshZohoAccessToken preserves the existing API domain when none is returned', async () => {
  const outcome = await withMockedFetch(
    (async () =>
      new Response(JSON.stringify({ access_token: 'new-access', expires_in: 3600 }), {
        status: 200,
      })) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, true)
  if (!outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.tokens.apiDomain, CURRENT_TOKENS.apiDomain)
})

test('refreshZohoAccessToken rejects an untrusted replacement API domain (temporary, not permanent)', async () => {
  const outcome = await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({
          access_token: 'new-access',
          api_domain: 'https://evil.example.com',
          expires_in: 3600,
        }),
        { status: 200 },
      )) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'untrusted_domain')
  assert.equal(outcome.permanent, false)
})

test('refreshZohoAccessToken rejects a missing/empty access token', async () => {
  const outcome = await withMockedFetch(
    (async () =>
      new Response(JSON.stringify({ api_domain: 'https://www.zohoapis.com', expires_in: 3600 }), {
        status: 200,
      })) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'malformed_response')
  assert.equal(outcome.permanent, false)
})

test('refreshZohoAccessToken rejects an invalid (non-positive) expires_in', async () => {
  const outcome = await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({ access_token: 'new-access', api_domain: 'https://www.zohoapis.com', expires_in: -5 }),
        { status: 200 },
      )) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'malformed_response')
})

test('refreshZohoAccessToken classifies the documented invalid_code error as a permanent, revoked-refresh-token failure', async () => {
  const outcome = await withMockedFetch(
    (async () => new Response(JSON.stringify({ error: 'invalid_code' }), { status: 400 })) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'invalid_refresh_token')
  assert.equal(outcome.permanent, true)
})

test('refreshZohoAccessToken classifies invalid_client as a permanent configuration failure, distinct from a revoked refresh token', async () => {
  const outcome = await withMockedFetch(
    (async () => new Response(JSON.stringify({ error: 'invalid_client' }), { status: 400 })) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'invalid_client_config')
  assert.equal(outcome.permanent, true)
})

test('refreshZohoAccessToken classifies a plain HTTP 429 as temporary rate limiting, honoring Retry-After', async () => {
  const outcome = await withMockedFetch(
    (async () =>
      new Response(JSON.stringify({}), {
        status: 429,
        headers: { 'Retry-After': '30' },
      })) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'rate_limited')
  assert.equal(outcome.permanent, false)
  assert.equal(outcome.retryAfterMs, 30_000)
})

test('refreshZohoAccessToken classifies a 5xx response with an empty JSON body as a temporary http_error', async () => {
  const outcome = await withMockedFetch(
    (async () => new Response('{}', { status: 503 })) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'http_error')
  assert.equal(outcome.permanent, false)
})

test('refreshZohoAccessToken classifies a non-JSON 5xx response as a temporary malformed_response', async () => {
  const outcome = await withMockedFetch(
    (async () => new Response('', { status: 503 })) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'malformed_response')
  assert.equal(outcome.permanent, false)
})

test('refreshZohoAccessToken surfaces a network error as temporary, not permanent', async () => {
  const outcome = await withMockedFetch(
    (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'network_error')
  assert.equal(outcome.permanent, false)
})

test('refreshZohoAccessToken surfaces a timeout as temporary', async (t) => {
  // Mocks the timer so the 10s request timeout fires instantly instead of
  // making this test actually wait 10 seconds.
  t.mock.timers.enable({ apis: ['setTimeout'] })

  const outcomePromise = withMockedFetch(
    (async (_input, init) => {
      return new Promise((_resolve, reject) => {
        const signal = init?.signal as AbortSignal | undefined
        signal?.addEventListener('abort', () => {
          const err = new Error('aborted')
          err.name = 'AbortError'
          reject(err)
        })
      }) as Promise<Response>
    }) as typeof fetch,
    () => refreshZohoAccessToken(ENV, CURRENT_TOKENS),
  )

  t.mock.timers.tick(10_000)
  const outcome = await outcomePromise

  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'timeout')
  assert.equal(outcome.permanent, false)
})

test('refreshZohoAccessToken returns missing_refresh_token (permanent) when there is no refresh token to use', async () => {
  const outcome = await refreshZohoAccessToken(ENV, { ...CURRENT_TOKENS, refreshToken: null })
  assert.equal(outcome.ok, false)
  if (outcome.ok) throw new Error('unreachable')
  assert.equal(outcome.code, 'missing_refresh_token')
  assert.equal(outcome.permanent, true)
})
