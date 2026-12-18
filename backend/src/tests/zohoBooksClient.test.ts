import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppEnv } from '../types/env.types.js'
import { SessionStore } from '../services/sessionStore.js'
import { ZohoTokenManager } from '../services/zohoTokenManager.js'
import { zohoBooksGet, ZohoBooksApiError } from '../services/zohoBooksClient.js'

const ENV: AppEnv = {
  port: 3001,
  nodeEnv: 'test',
  frontendOrigin: 'http://localhost:5199',
  zoho: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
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

function makeConnectedSession(apiDomain = 'https://www.zohoapis.com') {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'valid-access-token',
    refreshToken: 'refresh',
    apiDomain,
    accessTokenExpiresAt: Date.now() + 3600_000,
  })
  const tokenManager = new ZohoTokenManager(ENV, store)
  return { store, record, tokenManager }
}

test('zohoBooksGet rejects a path outside the allowed Zoho Books prefixes', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    zohoBooksGet(tokenManager, record.id, '/books/v3/invoices'),
    ZohoBooksApiError,
  )
})

test('zohoBooksGet builds the correct URL against the trusted api_domain, with the organization_id query param and the Zoho-oauthtoken header', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let capturedUrl: string | undefined
  let capturedAuth: string | null | undefined

  await withMockedFetch(
    (async (input, init) => {
      capturedUrl = String(input)
      capturedAuth = (init?.headers as Record<string, string> | undefined)?.Authorization
      return new Response(JSON.stringify({ code: 0, organizations: [] }), { status: 200 })
    }) as typeof fetch,
    () =>
      zohoBooksGet(
        tokenManager,
        record.id,
        '/books/v3/chartofaccounts?organization_id=945569405&account_name=Accounts%20Payable',
      ),
  )

  assert.equal(
    capturedUrl,
    'https://www.zohoapis.com/books/v3/chartofaccounts?organization_id=945569405&account_name=Accounts%20Payable',
  )
  assert.equal(capturedAuth, 'Zoho-oauthtoken valid-access-token')
})

test('zohoBooksGet rejects an untrusted api_domain stored on the session', async () => {
  const { tokenManager, record } = makeConnectedSession('https://evil.example.com')
  await assert.rejects(
    withMockedFetch(
      (async () => new Response(JSON.stringify({ code: 0 }), { status: 200 })) as typeof fetch,
      () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
    ),
    ZohoBooksApiError,
  )
})

test('zohoBooksGet requests redirect: "error" (credential-leak protection) and surfaces a resulting redirect as a safe error', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let capturedRedirectMode: string | undefined

  await assert.rejects(
    withMockedFetch(
      (async (_input, init) => {
        capturedRedirectMode = init?.redirect
        throw new TypeError('redirect mode is set to error')
      }) as typeof fetch,
      () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
    ),
    ZohoBooksApiError,
  )

  assert.equal(capturedRedirectMode, 'error')
})

test('zohoBooksGet treats a timeout as a safe, structured error', async (t) => {
  const { tokenManager, record } = makeConnectedSession()
  t.mock.timers.enable({ apis: ['setTimeout'] })

  const resultPromise = withMockedFetch(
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
    () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
  )

  // Let the pending getValidAccessToken()/fetch microtasks run so the real
  // (mocked) setTimeout inside zohoBooksGet is actually registered before we tick.
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(15_000)
  await assert.rejects(resultPromise, ZohoBooksApiError)
})

test('zohoBooksGet handles a Zoho error payload returned with HTTP 200 (code !== 0)', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      (async () =>
        new Response(JSON.stringify({ code: 57, message: 'something went wrong' }), {
          status: 200,
        })) as typeof fetch,
      () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
    ),
    ZohoBooksApiError,
  )
})

test('zohoBooksGet treats HTTP 403 as permission_denied, never as an expired token', async () => {
  const { tokenManager, record } = makeConnectedSession()
  try {
    await withMockedFetch(
      (async () => new Response(JSON.stringify({ code: 0 }), { status: 403 })) as typeof fetch,
      () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
    )
    assert.fail('expected a rejection')
  } catch (err) {
    assert.ok(err instanceof ZohoBooksApiError)
    assert.equal(err.kind, 'permission_denied')
  }
})

test('zohoBooksGet recovers once from an HTTP 401 by forcing renewal, then replays the request with the new token', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let callCount = 0
  let lastAuthHeader: string | undefined

  const result = await withMockedFetch(
    (async (input, init) => {
      callCount += 1
      lastAuthHeader = (init?.headers as Record<string, string> | undefined)?.Authorization
      if (String(input).includes('oauth/v2/token')) {
        return new Response(
          JSON.stringify({ access_token: 'new-access', api_domain: 'https://www.zohoapis.com', expires_in: 3600 }),
          { status: 200 },
        )
      }
      if (callCount === 1) {
        return new Response(JSON.stringify({ code: 0 }), { status: 401 })
      }
      return new Response(JSON.stringify({ code: 0, organizations: [] }), { status: 200 })
    }) as typeof fetch,
    () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
  )

  // call 1: organizations (401) -> call 2: token refresh -> call 3: organizations replay.
  assert.equal(callCount, 3)
  assert.equal(lastAuthHeader, 'Zoho-oauthtoken new-access')
  assert.ok(result)
})

test('zohoBooksGet does not loop forever on repeated 401s — exactly one recovery attempt', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let booksCallCount = 0

  await assert.rejects(
    withMockedFetch(
      (async (input) => {
        if (String(input).includes('oauth/v2/token')) {
          return new Response(
            JSON.stringify({ access_token: 'new-access', api_domain: 'https://www.zohoapis.com', expires_in: 3600 }),
            { status: 200 },
          )
        }
        booksCallCount += 1
        return new Response(JSON.stringify({ code: 0 }), { status: 401 })
      }) as typeof fetch,
      () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
    ),
    ZohoBooksApiError,
  )

  assert.equal(booksCallCount, 2, 'original request + exactly one replay, never more')
})

test('zohoBooksGet reuses a token already renewed by a concurrent request instead of forcing a redundant renewal on a delayed 401', async () => {
  const { tokenManager, record, store } = makeConnectedSession()
  let tokenEndpointCalls = 0
  let booksCalls = 0
  let lastAuthHeader: string | undefined

  const result = await withMockedFetch(
    (async (input, init) => {
      lastAuthHeader = (init?.headers as Record<string, string> | undefined)?.Authorization
      if (String(input).includes('oauth/v2/token')) {
        tokenEndpointCalls += 1
        return new Response(
          JSON.stringify({ access_token: 'forced-renew-access', api_domain: 'https://www.zohoapis.com', expires_in: 3600 }),
          { status: 200 },
        )
      }
      booksCalls += 1
      if (booksCalls === 1) {
        // Simulate a concurrent request's renewal completing right as this
        // one's (delayed) 401 for the now-superseded token arrives.
        store.setZohoTokens(record.id, {
          accessToken: 'already-renewed-by-concurrent-request',
          refreshToken: 'refresh',
          apiDomain: 'https://www.zohoapis.com',
          accessTokenExpiresAt: Date.now() + 3600_000,
        })
        return new Response(JSON.stringify({ code: 0 }), { status: 401 })
      }
      return new Response(JSON.stringify({ code: 0, organizations: [] }), { status: 200 })
    }) as typeof fetch,
    () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
  )

  assert.ok(result)
  assert.equal(tokenEndpointCalls, 0, 'no redundant Zoho token-endpoint call should happen')
  assert.equal(booksCalls, 2, 'original request + exactly one replay using the already-renewed token')
  assert.equal(lastAuthHeader, 'Zoho-oauthtoken already-renewed-by-concurrent-request')
})

test('zohoBooksGet retries a 429 with a bounded budget, honoring Retry-After, then succeeds', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let callCount = 0
  const waits: number[] = []

  const result = await withMockedFetch(
    (async () => {
      callCount += 1
      if (callCount === 1) {
        return new Response(JSON.stringify({ code: 0 }), {
          status: 429,
          headers: { 'Retry-After': '1' },
        })
      }
      return new Response(JSON.stringify({ code: 0, organizations: [] }), { status: 200 })
    }) as typeof fetch,
    () =>
      zohoBooksGet(tokenManager, record.id, '/books/v3/organizations', {
        wait: async (ms) => {
          waits.push(ms)
        },
      }),
  )

  assert.equal(callCount, 2)
  assert.deepEqual(waits, [1000])
  assert.ok(result)
})

test('zohoBooksGet exhausts its rate-limit retry budget and reports rate_limited', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let callCount = 0

  try {
    await withMockedFetch(
      (async () => {
        callCount += 1
        return new Response(JSON.stringify({ code: 0 }), { status: 429 })
      }) as typeof fetch,
      () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations', { wait: async () => {} }),
    )
    assert.fail('expected a rejection')
  } catch (err) {
    assert.ok(err instanceof ZohoBooksApiError)
    assert.equal(err.kind, 'rate_limited')
  }
  // 1 initial + 2 retries = 3 total attempts.
  assert.equal(callCount, 3)
})

test('zohoBooksGet error messages never include the access token or Authorization header', async () => {
  const { tokenManager, record } = makeConnectedSession()
  try {
    await withMockedFetch(
      (async () => new Response(JSON.stringify({ code: 57, message: 'bad request' }), { status: 200 })) as typeof fetch,
      () => zohoBooksGet(tokenManager, record.id, '/books/v3/organizations'),
    )
    assert.fail('expected a rejection')
  } catch (err) {
    assert.ok(err instanceof Error)
    assert.ok(!err.message.includes('valid-access-token'))
    assert.ok(!err.message.toLowerCase().includes('zoho-oauthtoken'))
  }
})

test('zohoBooksGet reports no_session/auth_failed appropriately when there is no usable token', async () => {
  const store = new SessionStore()
  const tokenManager = new ZohoTokenManager(ENV, store)
  try {
    await zohoBooksGet(tokenManager, 'unknown-session', '/books/v3/organizations')
    assert.fail('expected a rejection')
  } catch (err) {
    assert.ok(err instanceof ZohoBooksApiError)
    assert.equal(err.kind, 'no_session')
  }
})
