import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { createApp } from '../app.js'
import type { AppEnv } from '../types/env.types.js'

const TEST_ENV: AppEnv = {
  port: 0,
  nodeEnv: 'test',
  frontendOrigin: 'http://localhost:5199',
  zoho: {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    redirectUri: 'http://localhost:5199/oauthCallback',
    authorizationEndpoint: 'https://accounts.zoho.com/oauth/v2/auth',
    tokenEndpoint: 'https://accounts.zoho.com/oauth/v2/token',
    scope: 'ZohoBooks.settings.READ,ZohoBooks.accountants.READ',
  },
  sessionSecret: 'a'.repeat(40),
}

let baseUrl: string
let server: import('node:http').Server

before(async () => {
  const app = createApp(TEST_ENV)
  server = app.listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const address = server.address() as AddressInfo
  baseUrl = `http://127.0.0.1:${address.port}`
})

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()))
  })
})

test('GET /api/health returns the exact documented shape', async () => {
  const response = await fetch(`${baseUrl}/api/health`)
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.deepEqual(body, {
    status: 'ok',
    service: 'consolidated-finance-report-backend',
  })
})

interface ApiErrorBody {
  success: false
  error: { code: string; message: string }
}

test('unknown route returns a standardized 404 error response', async () => {
  const response = await fetch(`${baseUrl}/api/does-not-exist`)
  assert.equal(response.status, 404)
  const body = (await response.json()) as ApiErrorBody
  assert.equal(body.success, false)
  assert.equal(body.error.code, 'not_found')
})

test('GET /api/auth/zoho/status reports disconnected when there is no session token', async () => {
  const response = await fetch(`${baseUrl}/api/auth/zoho/status`)
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.deepEqual(body, {
    success: true,
    data: {
      connected: false,
      provider: 'zoho-server-oauth',
      accessTokenExpiresAt: null,
      autoRenewalAvailable: false,
      renewalStatus: 'idle',
      lastSuccessfulRenewalAt: null,
      reconnectRequired: false,
      renewalErrorCode: null,
    },
  })
})

test('GET /auth/zoho/connect redirects to the Zoho authorization endpoint', async () => {
  const response = await fetch(`${baseUrl}/api/auth/zoho/connect`, { redirect: 'manual' })
  assert.equal(response.status, 302)
  const location = response.headers.get('location')
  assert.ok(location?.startsWith('https://accounts.zoho.com/oauth/v2/auth?'))
  const url = new URL(location!)
  assert.equal(url.searchParams.get('client_id'), 'test-client-id')
  assert.equal(url.searchParams.get('response_type'), 'code')
  assert.equal(url.searchParams.get('access_type'), 'offline')
  assert.ok(url.searchParams.get('state'))
})

test('GET /auth/zoho/connect sets a session cookie with HttpOnly, SameSite=Lax, and no Secure in test/dev', async () => {
  const response = await fetch(`${baseUrl}/api/auth/zoho/connect`, { redirect: 'manual' })
  const setCookie = response.headers.get('set-cookie')
  assert.ok(setCookie?.includes('HttpOnly'))
  assert.ok(setCookie?.includes('SameSite=Lax'))
  assert.ok(!setCookie?.includes('Secure'))
})

test('full flow: connect -> callback with a mocked successful token exchange -> status reports connected', async (t) => {
  const connectResponse = await fetch(`${baseUrl}/api/auth/zoho/connect`, {
    redirect: 'manual',
  })
  const sessionCookie = connectResponse.headers
    .get('set-cookie')
    ?.split(';')[0]
  const state = new URL(connectResponse.headers.get('location')!).searchParams.get('state')
  assert.ok(sessionCookie && state)

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      if (typeof input === 'string' && input.includes('oauth/v2/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'access-123',
            refresh_token: 'refresh-123',
            api_domain: 'https://www.zohoapis.com',
            expires_in: 3600,
          }),
          { status: 200 },
        )
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const callbackResponse = await fetch(
    `${baseUrl}/oauthCallback?code=good-code&state=${state}`,
    { headers: { Cookie: sessionCookie! }, redirect: 'manual' },
  )
  assert.equal(callbackResponse.status, 302)
  const callbackLocation = new URL(callbackResponse.headers.get('location')!)
  assert.equal(callbackLocation.searchParams.get('zohoAuthError'), null)

  const freshCookie = callbackResponse.headers.get('set-cookie')?.split(';')[0]
  assert.ok(freshCookie && freshCookie !== sessionCookie)

  const statusResponse = await fetch(`${baseUrl}/api/auth/zoho/status`, {
    headers: { Cookie: freshCookie! },
  })
  interface StatusBody {
    data: { connected: boolean; autoRenewalAvailable: boolean; [key: string]: unknown }
  }
  const statusBody = (await statusResponse.json()) as StatusBody
  assert.equal(statusBody.data.connected, true)
  assert.equal(statusBody.data.autoRenewalAvailable, true)
  assert.equal('accessToken' in statusBody.data, false)
  assert.equal('refreshToken' in statusBody.data, false)
})

test('GET /api/auth/zoho/status proactively renews a near-expiry access token', async (t) => {
  const connectResponse = await fetch(`${baseUrl}/api/auth/zoho/connect`, {
    redirect: 'manual',
  })
  const sessionCookie = connectResponse.headers.get('set-cookie')?.split(';')[0]
  const state = new URL(connectResponse.headers.get('location')!).searchParams.get('state')
  assert.ok(sessionCookie && state)

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      if (typeof input === 'string' && input.includes('oauth/v2/token')) {
        return new Response(
          JSON.stringify({
            // Within the 300s renewal threshold on arrival.
            access_token: 'access-about-to-expire',
            refresh_token: 'refresh-123',
            api_domain: 'https://www.zohoapis.com',
            expires_in: 100,
          }),
          { status: 200 },
        )
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const callbackResponse = await fetch(
    `${baseUrl}/oauthCallback?code=good-code&state=${state}`,
    { headers: { Cookie: sessionCookie! }, redirect: 'manual' },
  )
  const freshCookie = callbackResponse.headers.get('set-cookie')?.split(';')[0]
  assert.ok(freshCookie)

  // Second token-endpoint call (the renewal) returns a fresh, long-lived token.
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      if (typeof input === 'string' && input.includes('oauth/v2/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'access-renewed',
            api_domain: 'https://www.zohoapis.com',
            expires_in: 3600,
          }),
          { status: 200 },
        )
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const statusResponse = await fetch(`${baseUrl}/api/auth/zoho/status`, {
    headers: { Cookie: freshCookie! },
  })
  interface StatusBody {
    data: {
      connected: boolean
      renewalStatus: string
      lastSuccessfulRenewalAt: string | null
    }
  }
  const statusBody = (await statusResponse.json()) as StatusBody
  assert.equal(statusBody.data.connected, true)
  assert.equal(statusBody.data.renewalStatus, 'renewed')
  assert.ok(statusBody.data.lastSuccessfulRenewalAt)
})

test('GET /oauthCallback with denied consent redirects with access_denied, without a state lookup', async () => {
  const response = await fetch(`${baseUrl}/oauthCallback?error=access_denied`, {
    redirect: 'manual',
  })
  assert.equal(response.status, 302)
  const location = new URL(response.headers.get('location')!)
  assert.equal(location.searchParams.get('zohoAuthError'), 'access_denied')
})

test('GET /oauthCallback with an invalid/missing state redirects to the dashboard with an error flag, without calling Zoho', async () => {
  const response = await fetch(`${baseUrl}/oauthCallback?code=abc&state=does-not-exist`, {
    redirect: 'manual',
  })
  assert.equal(response.status, 302)
  const location = new URL(response.headers.get('location')!)
  assert.equal(location.origin, 'http://localhost:5199')
  assert.equal(location.searchParams.get('zohoAuthError'), 'invalid_state')
})

test('POST /api/auth/zoho/disconnect rejects a mismatched Origin header (CSRF defense-in-depth)', async () => {
  const response = await fetch(`${baseUrl}/api/auth/zoho/disconnect`, {
    method: 'POST',
    headers: { Origin: 'http://evil.example.com' },
  })
  assert.equal(response.status, 403)
})

test('POST /api/auth/zoho/disconnect succeeds and clears the session cookie', async () => {
  const response = await fetch(`${baseUrl}/api/auth/zoho/disconnect`, {
    method: 'POST',
    headers: { Origin: 'http://localhost:5199' },
  })
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.deepEqual(body, { success: true, data: { disconnected: true, zohoRevoked: false } })
  const setCookie = response.headers.get('set-cookie')
  assert.ok(setCookie?.includes('Max-Age=0'))
})

test('CORS: allows the configured frontend origin', async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'http://localhost:5199' },
  })
  assert.equal(
    response.headers.get('access-control-allow-origin'),
    'http://localhost:5199',
  )
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true')
})

test('CORS: does not reflect an unapproved origin', async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'http://evil.example.com' },
  })
  assert.equal(response.headers.get('access-control-allow-origin'), null)
})

test('sets secure response headers', async () => {
  const response = await fetch(`${baseUrl}/api/health`)
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('x-frame-options'), 'DENY')
  assert.equal(response.headers.get('x-powered-by'), null)
})

async function connectAndAuthenticate(
  t: { mock: { method: typeof import('node:test').mock.method } },
  tokenResponse: Record<string, unknown>,
): Promise<string> {
  const connectResponse = await fetch(`${baseUrl}/api/auth/zoho/connect`, { redirect: 'manual' })
  const sessionCookie = connectResponse.headers.get('set-cookie')?.split(';')[0]
  const state = new URL(connectResponse.headers.get('location')!).searchParams.get('state')
  if (!sessionCookie || !state) throw new Error('failed to start connect flow')

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      if (typeof input === 'string' && input.includes('oauth/v2/token')) {
        return new Response(JSON.stringify(tokenResponse), { status: 200 })
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const callbackResponse = await fetch(`${baseUrl}/oauthCallback?code=good-code&state=${state}`, {
    headers: { Cookie: sessionCookie },
    redirect: 'manual',
  })
  const freshCookie = callbackResponse.headers.get('set-cookie')?.split(';')[0]
  if (!freshCookie) throw new Error('callback did not issue a fresh session cookie')
  return freshCookie
}

test('GET /api/organizations rejects an unauthenticated request with 401, before any Zoho call', async () => {
  const response = await fetch(`${baseUrl}/api/organizations`)
  assert.equal(response.status, 401)
  const body = (await response.json()) as ApiErrorBody
  assert.equal(body.success, false)
  assert.equal(body.error.code, 'not_authenticated')
})

test('GET /api/accounts-payable/report rejects an unauthenticated request with 401, before any Zoho call', async () => {
  const response = await fetch(`${baseUrl}/api/accounts-payable/report`)
  assert.equal(response.status, 401)
  const body = (await response.json()) as ApiErrorBody
  assert.equal(body.success, false)
  assert.equal(body.error.code, 'not_authenticated')
})

test('GET /api/organizations and /api/accounts-payable/report both set Cache-Control: no-store', async (t) => {
  const cookie = await connectAndAuthenticate(t, {
    access_token: 'access-orgs-1',
    refresh_token: 'refresh-orgs-1',
    api_domain: 'https://www.zohoapis.com',
    expires_in: 3600,
  })

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input)
      if (url.includes('zohoapis.com') && url.includes('/organizations')) {
        return new Response(JSON.stringify({ code: 0, organizations: [] }), { status: 200 })
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const orgsResponse = await fetch(`${baseUrl}/api/organizations`, { headers: { Cookie: cookie } })
  assert.equal(orgsResponse.headers.get('cache-control'), 'no-store')

  const reportResponse = await fetch(`${baseUrl}/api/accounts-payable/report`, { headers: { Cookie: cookie } })
  assert.equal(reportResponse.headers.get('cache-control'), 'no-store')
})

test('GET /api/organizations returns the live, dynamically-discovered active organizations for an authenticated session', async (t) => {
  const cookie = await connectAndAuthenticate(t, {
    access_token: 'access-orgs-2',
    refresh_token: 'refresh-orgs-2',
    api_domain: 'https://www.zohoapis.com',
    expires_in: 3600,
  })

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input)
      if (url.includes('zohoapis.com') && url.includes('/organizations')) {
        return new Response(
          JSON.stringify({
            code: 0,
            organizations: [
              { organization_id: 'org-a', name: 'Org A', currency_code: 'LKR', is_org_active: true },
              { organization_id: 'org-b', name: 'Org B (inactive)', currency_code: 'LKR', is_org_active: false },
            ],
          }),
          { status: 200 },
        )
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const response = await fetch(`${baseUrl}/api/organizations`, { headers: { Cookie: cookie } })
  assert.equal(response.status, 200)
  const body = (await response.json()) as {
    success: true
    data: { organizations: Array<{ organizationId: string }> }
  }
  assert.equal(body.success, true)
  assert.equal(body.data.organizations.length, 1)
  assert.equal(body.data.organizations[0].organizationId, 'org-a')
})

test('GET /api/accounts-payable/report returns a consolidated report with per-organization detail, for an authenticated session', async (t) => {
  const cookie = await connectAndAuthenticate(t, {
    access_token: 'access-report-1',
    refresh_token: 'refresh-report-1',
    api_domain: 'https://www.zohoapis.com',
    expires_in: 3600,
  })

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input)
      if (url.includes('zohoapis.com') && url.includes('/organizations')) {
        return new Response(
          JSON.stringify({
            code: 0,
            organizations: [{ organization_id: 'org-a', name: 'Org A', currency_code: 'LKR', is_org_active: true }],
          }),
          { status: 200 },
        )
      }
      if (url.includes('chartofaccounts?')) {
        return new Response(
          JSON.stringify({
            code: 0,
            chartofaccounts: [
              {
                account_id: 'acc-a',
                account_name: 'Accounts Payable',
                account_type: 'accounts_payable',
                is_active: true,
              },
            ],
            page_context: { has_more_page: false },
          }),
          { status: 200 },
        )
      }
      if (url.includes('chartofaccounts/acc-a')) {
        return new Response(
          JSON.stringify({
            code: 0,
            chart_of_account: {
              account_id: 'acc-a',
              account_type: 'accounts_payable',
              closing_balance: 777.5,
              isdebit: false,
              is_active: true,
            },
          }),
          { status: 200 },
        )
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const response = await fetch(`${baseUrl}/api/accounts-payable/report`, { headers: { Cookie: cookie } })
  assert.equal(response.status, 200)
  interface ReportBody {
    success: true
    data: {
      organizations: Array<{ organizationId: string; status: string; balance: number | null }>
      summary: { total: number | null }
    }
  }
  const body = (await response.json()) as ReportBody
  assert.equal(body.success, true)
  assert.equal(body.data.organizations.length, 1)
  assert.equal(body.data.organizations[0].status, 'success')
  assert.equal(body.data.organizations[0].balance, 777.5)
  assert.equal(body.data.summary.total, 777.5)
  assert.ok(!JSON.stringify(body).includes('access-report-1'), 'response must never leak the access token')
})

test('GET /api/accounts-payable/report returns a real error (never an empty successful report) on a global organization-discovery failure', async (t) => {
  const cookie = await connectAndAuthenticate(t, {
    access_token: 'access-report-2',
    refresh_token: 'refresh-report-2',
    api_domain: 'https://www.zohoapis.com',
    expires_in: 3600,
  })

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input)
      if (url.includes('zohoapis.com') && url.includes('/organizations')) {
        return new Response('', { status: 500 })
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const response = await fetch(`${baseUrl}/api/accounts-payable/report`, { headers: { Cookie: cookie } })
  assert.notEqual(response.status, 200)
  const body = (await response.json()) as ApiErrorBody
  assert.equal(body.success, false)
})

test('GET /api/accounts-payable/report returns a partial report (mixed statuses) when only some organizations succeed', async (t) => {
  const cookie = await connectAndAuthenticate(t, {
    access_token: 'access-report-3',
    refresh_token: 'refresh-report-3',
    api_domain: 'https://www.zohoapis.com',
    expires_in: 3600,
  })

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input)
      if (url.includes('zohoapis.com') && url.includes('/organizations')) {
        return new Response(
          JSON.stringify({
            code: 0,
            organizations: [
              { organization_id: 'org-ok', name: 'Org OK', currency_code: 'LKR', is_org_active: true },
              { organization_id: 'org-broken', name: 'Org Broken', currency_code: 'LKR', is_org_active: true },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('organization_id=org-ok') && url.includes('chartofaccounts?')) {
        return new Response(
          JSON.stringify({
            code: 0,
            chartofaccounts: [
              {
                account_id: 'acc-ok',
                account_name: 'Accounts Payable',
                account_type: 'accounts_payable',
                is_active: true,
              },
            ],
            page_context: { has_more_page: false },
          }),
          { status: 200 },
        )
      }
      if (url.includes('chartofaccounts/acc-ok')) {
        return new Response(
          JSON.stringify({
            code: 0,
            chart_of_account: {
              account_id: 'acc-ok',
              account_type: 'accounts_payable',
              closing_balance: 50,
              isdebit: false,
              is_active: true,
            },
          }),
          { status: 200 },
        )
      }
      if (url.includes('organization_id=org-broken') && url.includes('chartofaccounts?')) {
        return new Response('', { status: 500 })
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const response = await fetch(`${baseUrl}/api/accounts-payable/report`, { headers: { Cookie: cookie } })
  assert.equal(response.status, 200)
  interface ReportBody {
    data: { organizations: Array<{ organizationId: string; status: string }>; isComplete: boolean }
  }
  const body = (await response.json()) as ReportBody
  assert.equal(body.data.isComplete, false)
  const byId = Object.fromEntries(body.data.organizations.map((o) => [o.organizationId, o.status]))
  assert.equal(byId['org-ok'], 'success')
  assert.equal(byId['org-broken'], 'failed')
})

for (const param of ['from_date', 'to_date', 'date', 'as_of_date']) {
  test(`GET /api/accounts-payable/report?${param}=... is rejected with 400 historical_date_range_unsupported`, async (t) => {
    const cookie = await connectAndAuthenticate(t, {
      access_token: `access-date-${param}`,
      refresh_token: `refresh-date-${param}`,
      api_domain: 'https://www.zohoapis.com',
      expires_in: 3600,
    })

    const response = await fetch(`${baseUrl}/api/accounts-payable/report?${param}=2025-01-01`, {
      headers: { Cookie: cookie },
    })
    assert.equal(response.status, 400)
    const body = (await response.json()) as ApiErrorBody
    assert.equal(body.error.code, 'historical_date_range_unsupported')
  })
}

test('GET /api/accounts-payable/report never returns a completed report after the session ended mid-flight', async (t) => {
  const cookie = await connectAndAuthenticate(t, {
    access_token: 'access-midflight',
    refresh_token: 'refresh-midflight',
    api_domain: 'https://www.zohoapis.com',
    expires_in: 3600,
  })

  const originalFetch = globalThis.fetch
  t.mock.method(
    globalThis,
    'fetch',
    (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input)
      if (url.includes('zohoapis.com') && url.includes('/organizations')) {
        // Disconnect the session while the organizations call is "in flight",
        // before the report has finished being computed.
        await fetch(`${baseUrl}/api/auth/zoho/disconnect`, {
          method: 'POST',
          headers: { Cookie: cookie, Origin: 'http://localhost:5199' },
        })
        return new Response(JSON.stringify({ code: 0, organizations: [] }), { status: 200 })
      }
      return originalFetch(input as never, init)
    }) as typeof fetch,
  )

  const response = await fetch(`${baseUrl}/api/accounts-payable/report`, { headers: { Cookie: cookie } })
  assert.equal(response.status, 401)
  const body = (await response.json()) as ApiErrorBody
  assert.equal(body.error.code, 'session_ended')
})
