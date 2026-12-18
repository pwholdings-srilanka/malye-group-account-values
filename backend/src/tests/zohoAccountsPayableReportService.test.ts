import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppEnv } from '../types/env.types.js'
import { SessionStore } from '../services/sessionStore.js'
import { ZohoTokenManager } from '../services/zohoTokenManager.js'
import { ZohoBooksApiError } from '../services/zohoBooksClient.js'
import {
  discoverAccountsPayableAccount,
  getAccountsPayableClosingBalance,
  getConsolidatedAccountsPayableReport,
  getConsolidatedAccountsPayableReportDeduped,
  toSignedBalance,
} from '../services/zohoAccountsPayableReportService.js'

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

function makeConnectedSession() {
  const store = new SessionStore()
  const record = store.create()
  store.setZohoTokens(record.id, {
    accessToken: 'valid-access-token',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  })
  const tokenManager = new ZohoTokenManager(ENV, store)
  return { tokenManager, record }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

/** Routes a mocked fetch by URL substring, in order, for multi-step workflows. */
function routedFetch(routes: Array<[match: string, respond: () => Response]>): typeof fetch {
  return (async (input) => {
    const url = String(input)
    for (const [match, respond] of routes) {
      if (url.includes(match)) return respond()
    }
    throw new Error(`No mock route matched: ${url}`)
  }) as typeof fetch
}

function coaListResponse(records: unknown[], hasMore = false) {
  return jsonResponse({ code: 0, chartofaccounts: records, page_context: { has_more_page: hasMore } })
}

function coaDetailResponse(detail: Record<string, unknown>) {
  return jsonResponse({ code: 0, chart_of_account: detail })
}

const AP_NAME = 'Accounts Payable'

test('toSignedBalance: credit is positive, debit is negative, -0 normalizes to 0', () => {
  assert.equal(toSignedBalance(100, false), 100)
  assert.equal(toSignedBalance(100, true), -100)
  assert.equal(toSignedBalance(0, true), 0)
  assert.equal(Object.is(toSignedBalance(0, true), -0), false)
})

test('discoverAccountsPayableAccount: identifies the correct AP account', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts?',
        () =>
          coaListResponse([
            { account_id: 'acc-1', account_name: AP_NAME, account_type: 'accounts_payable', is_active: true },
          ]),
      ],
    ]),
    () => discoverAccountsPayableAccount(tokenManager, record.id, 'org-1'),
  )
  assert.equal(result.status, 'found')
  assert.equal(result.accountId, 'acc-1')
})

test('discoverAccountsPayableAccount: multiple active matches are reported as ambiguous, never guessed', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts?',
        () =>
          coaListResponse([
            { account_id: 'acc-1', account_name: AP_NAME, account_type: 'accounts_payable', is_active: true },
            { account_id: 'acc-2', account_name: AP_NAME, account_type: 'accounts_payable', is_active: true },
          ]),
      ],
    ]),
    () => discoverAccountsPayableAccount(tokenManager, record.id, 'org-1'),
  )
  assert.equal(result.status, 'ambiguous')
  assert.equal(result.accountId, null)
})

test('discoverAccountsPayableAccount: no match is reported as not_found', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([['chartofaccounts?', () => coaListResponse([])]]),
    () => discoverAccountsPayableAccount(tokenManager, record.id, 'org-1'),
  )
  assert.equal(result.status, 'not_found')
})

test('discoverAccountsPayableAccount: an inactive-only match is reported as inactive', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts?',
        () =>
          coaListResponse([
            { account_id: 'acc-1', account_name: AP_NAME, account_type: 'accounts_payable', is_active: false },
          ]),
      ],
    ]),
    () => discoverAccountsPayableAccount(tokenManager, record.id, 'org-1'),
  )
  assert.equal(result.status, 'inactive')
})

test('discoverAccountsPayableAccount: a match with the wrong account_type is rejected', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts?',
        () =>
          coaListResponse([
            { account_id: 'acc-1', account_name: AP_NAME, account_type: 'other_current_liability', is_active: true },
          ]),
      ],
    ]),
    () => discoverAccountsPayableAccount(tokenManager, record.id, 'org-1'),
  )
  assert.equal(result.status, 'wrong_type')
})

test('discoverAccountsPayableAccount: a record missing account_id throws malformed_response', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([
        ['chartofaccounts?', () => coaListResponse([{ account_name: AP_NAME, account_type: 'accounts_payable' }])],
      ]),
      () => discoverAccountsPayableAccount(tokenManager, record.id, 'org-1'),
    ),
    ZohoBooksApiError,
  )
})

test('discoverAccountsPayableAccount: follows pagination (page_context.has_more_page) across pages', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let calls = 0
  const result = await withMockedFetch(
    (async (input) => {
      const url = String(input)
      assert.ok(url.includes('chartofaccounts?'))
      calls += 1
      if (url.includes('page=1')) {
        return coaListResponse(
          [{ account_id: 'other', account_name: 'Other Account', account_type: 'expense', is_active: true }],
          true,
        )
      }
      return coaListResponse([
        { account_id: 'acc-1', account_name: AP_NAME, account_type: 'accounts_payable', is_active: true },
      ])
    }) as typeof fetch,
    () => discoverAccountsPayableAccount(tokenManager, record.id, 'org-1'),
  )
  assert.equal(calls, 2)
  assert.equal(result.status, 'found')
  assert.equal(result.accountId, 'acc-1')
})

test('getAccountsPayableClosingBalance: uses closing_balance, ignoring a differing current_balance', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts/acc-1',
        () =>
          coaDetailResponse({
            account_id: 'acc-1',
            account_type: 'accounts_payable',
            closing_balance: 609693.16,
            current_balance: 999999,
            isdebit: false,
            is_active: true,
          }),
      ],
    ]),
    () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
  )
  assert.equal(result.balance, 609693.16)
})

test('getAccountsPayableClosingBalance: credit balance is positive', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts/acc-1',
        () =>
          coaDetailResponse({
            account_id: 'acc-1',
            account_type: 'accounts_payable',
            closing_balance: 500,
            isdebit: false,
            is_active: true,
          }),
      ],
    ]),
    () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
  )
  assert.equal(result.balance, 500)
  assert.equal(result.isDebit, false)
})

test('getAccountsPayableClosingBalance: debit balance is negative', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts/acc-1',
        () =>
          coaDetailResponse({
            account_id: 'acc-1',
            account_type: 'accounts_payable',
            closing_balance: 500,
            isdebit: true,
            is_active: true,
          }),
      ],
    ]),
    () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
  )
  assert.equal(result.balance, -500)
  assert.equal(result.isDebit, true)
})

test('getAccountsPayableClosingBalance: a successful zero balance is returned, not treated as missing', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    routedFetch([
      [
        'chartofaccounts/acc-1',
        () =>
          coaDetailResponse({
            account_id: 'acc-1',
            account_type: 'accounts_payable',
            closing_balance: 0,
            isdebit: false,
            is_active: true,
          }),
      ],
    ]),
    () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
  )
  assert.equal(result.balance, 0)
})

test('getAccountsPayableClosingBalance: missing/invalid closing_balance throws malformed_response', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([
        [
          'chartofaccounts/acc-1',
          () =>
            coaDetailResponse({
              account_id: 'acc-1',
              account_type: 'accounts_payable',
              isdebit: false,
              is_active: true,
            }),
        ],
      ]),
      () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
    ),
    ZohoBooksApiError,
  )
})

test('getAccountsPayableClosingBalance: missing/invalid isdebit throws malformed_response', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([
        [
          'chartofaccounts/acc-1',
          () =>
            coaDetailResponse({
              account_id: 'acc-1',
              account_type: 'accounts_payable',
              closing_balance: 100,
              is_active: true,
            }),
        ],
      ]),
      () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
    ),
    ZohoBooksApiError,
  )
})

test('getAccountsPayableClosingBalance: a mismatched returned account_id throws malformed_response', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([
        [
          'chartofaccounts/acc-1',
          () =>
            coaDetailResponse({
              account_id: 'acc-DIFFERENT',
              account_type: 'accounts_payable',
              closing_balance: 100,
              isdebit: false,
              is_active: true,
            }),
        ],
      ]),
      () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
    ),
    ZohoBooksApiError,
  )
})

test('getAccountsPayableClosingBalance: wrong account_type on the detail call throws malformed_response', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([
        [
          'chartofaccounts/acc-1',
          () =>
            coaDetailResponse({
              account_id: 'acc-1',
              account_type: 'expense',
              closing_balance: 100,
              isdebit: false,
              is_active: true,
            }),
        ],
      ]),
      () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
    ),
    ZohoBooksApiError,
  )
})

test('getAccountsPayableClosingBalance: inactive on the detail call throws malformed_response', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([
        [
          'chartofaccounts/acc-1',
          () =>
            coaDetailResponse({
              account_id: 'acc-1',
              account_type: 'accounts_payable',
              closing_balance: 100,
              isdebit: false,
              is_active: false,
            }),
        ],
      ]),
      () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
    ),
    ZohoBooksApiError,
  )
})

test('getAccountsPayableClosingBalance: an upstream request failure propagates', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([['chartofaccounts/acc-1', () => new Response('', { status: 500 })]]),
      () => getAccountsPayableClosingBalance(tokenManager, record.id, 'org-1', 'acc-1'),
    ),
    ZohoBooksApiError,
  )
})

function orgsResponse(orgs: Array<{ id: string; name: string; currency: string }>) {
  return jsonResponse({
    code: 0,
    organizations: orgs.map((o) => ({
      organization_id: o.id,
      name: o.name,
      currency_code: o.currency,
      is_org_active: true,
    })),
  })
}

test('getConsolidatedAccountsPayableReport: assembles a full report with mixed success/failed/unavailable orgs, one failure never cancels the others', async () => {
  const { tokenManager, record } = makeConnectedSession()

  const fetchImpl = (async (input) => {
    const url = String(input)
    if (url.includes('/organizations')) {
      return orgsResponse([
        { id: 'org-ok', name: 'Org OK', currency: 'LKR' },
        { id: 'org-denied', name: 'Org Denied', currency: 'LKR' },
        { id: 'org-broken', name: 'Org Broken', currency: 'LKR' },
      ])
    }
    if (url.includes('organization_id=org-ok') && url.includes('chartofaccounts?')) {
      return coaListResponse([
        { account_id: 'acc-ok', account_name: AP_NAME, account_type: 'accounts_payable', is_active: true },
      ])
    }
    if (url.includes('chartofaccounts/acc-ok')) {
      return coaDetailResponse({
        account_id: 'acc-ok',
        account_type: 'accounts_payable',
        closing_balance: 123.45,
        isdebit: false,
        is_active: true,
      })
    }
    if (url.includes('organization_id=org-denied') && url.includes('chartofaccounts?')) {
      return new Response(JSON.stringify({ code: 0 }), { status: 403 })
    }
    if (url.includes('organization_id=org-broken') && url.includes('chartofaccounts?')) {
      return new Response('', { status: 500 })
    }
    throw new Error(`Unexpected URL in test: ${url}`)
  }) as typeof fetch

  const report = await withMockedFetch(fetchImpl, () => getConsolidatedAccountsPayableReport(tokenManager, record.id))

  assert.equal(report.organizations.length, 3)
  const byId = Object.fromEntries(report.organizations.map((o) => [o.organizationId, o]))
  assert.equal(byId['org-ok'].status, 'success')
  assert.equal(byId['org-ok'].balance, 123.45)
  assert.equal(byId['org-denied'].status, 'unavailable')
  assert.equal(byId['org-broken'].status, 'failed')
  assert.equal(report.isComplete, false)
  assert.equal(report.summary.successfulCount, 1)
})

test('getConsolidatedAccountsPayableReport: account discovery happens before balance retrieval', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const callOrder: string[] = []
  const fetchImpl = (async (input) => {
    const url = String(input)
    if (url.includes('/organizations')) return orgsResponse([{ id: 'org-1', name: 'Org 1', currency: 'LKR' }])
    if (url.includes('chartofaccounts?')) {
      callOrder.push('discovery')
      return coaListResponse([
        { account_id: 'acc-1', account_name: AP_NAME, account_type: 'accounts_payable', is_active: true },
      ])
    }
    if (url.includes('chartofaccounts/acc-1')) {
      callOrder.push('balance')
      return coaDetailResponse({
        account_id: 'acc-1',
        account_type: 'accounts_payable',
        closing_balance: 10,
        isdebit: false,
        is_active: true,
      })
    }
    throw new Error(`Unexpected URL: ${url}`)
  }) as typeof fetch

  await withMockedFetch(fetchImpl, () => getConsolidatedAccountsPayableReport(tokenManager, record.id))
  assert.deepEqual(callOrder, ['discovery', 'balance'])
})

test('getConsolidatedAccountsPayableReport: bounds concurrency to at most 3 in-flight organization resolutions', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let inFlight = 0
  let maxInFlight = 0

  const orgs = Array.from({ length: 8 }, (_, i) => ({ id: `org-${i}`, name: `Org ${i}`, currency: 'LKR' }))

  const fetchImpl = (async (input) => {
    const url = String(input)
    if (url.includes('/organizations')) return orgsResponse(orgs)
    if (url.includes('chartofaccounts?')) {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return coaListResponse([])
    }
    throw new Error(`Unexpected URL: ${url}`)
  }) as typeof fetch

  await withMockedFetch(fetchImpl, () => getConsolidatedAccountsPayableReport(tokenManager, record.id))
  assert.ok(maxInFlight <= 3, `expected concurrency <= 3, saw ${maxInFlight}`)
})

test('getConsolidatedAccountsPayableReport: a global organization-discovery failure propagates, never an empty success', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      routedFetch([['/organizations', () => new Response('', { status: 500 })]]),
      () => getConsolidatedAccountsPayableReport(tokenManager, record.id),
    ),
    ZohoBooksApiError,
  )
})

test('getConsolidatedAccountsPayableReportDeduped: concurrent calls for the same session share one in-flight promise', async () => {
  const { tokenManager, record } = makeConnectedSession()
  let orgCallCount = 0
  const fetchImpl = (async (input) => {
    const url = String(input)
    if (url.includes('/organizations')) {
      orgCallCount += 1
      await new Promise((resolve) => setTimeout(resolve, 10))
      return orgsResponse([])
    }
    throw new Error(`Unexpected URL: ${url}`)
  }) as typeof fetch

  await withMockedFetch(fetchImpl, async () => {
    const [a, b] = await Promise.all([
      getConsolidatedAccountsPayableReportDeduped(tokenManager, record.id),
      getConsolidatedAccountsPayableReportDeduped(tokenManager, record.id),
    ])
    assert.equal(orgCallCount, 1)
    assert.equal(a.generatedAt, b.generatedAt)
  })
})

test('getConsolidatedAccountsPayableReportDeduped: different sessions are never shared or blocked', async () => {
  const { tokenManager, record: recordA } = makeConnectedSession()
  const store = new SessionStore()
  const recordB = store.create()
  store.setZohoTokens(recordB.id, {
    accessToken: 'token-b',
    refreshToken: 'refresh-b',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  })
  const tokenManagerB = new ZohoTokenManager(ENV, store)

  let orgCallCount = 0
  const fetchImpl = (async (input) => {
    const url = String(input)
    if (url.includes('/organizations')) {
      orgCallCount += 1
      return orgsResponse([])
    }
    throw new Error(`Unexpected URL: ${url}`)
  }) as typeof fetch

  await withMockedFetch(fetchImpl, () =>
    Promise.all([
      getConsolidatedAccountsPayableReportDeduped(tokenManager, recordA.id),
      getConsolidatedAccountsPayableReportDeduped(tokenManagerB, recordB.id),
    ]),
  )
  assert.equal(orgCallCount, 2)
})
