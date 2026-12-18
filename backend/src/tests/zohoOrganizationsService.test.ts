import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppEnv } from '../types/env.types.js'
import { SessionStore } from '../services/sessionStore.js'
import { ZohoTokenManager } from '../services/zohoTokenManager.js'
import { ZohoBooksApiError } from '../services/zohoBooksClient.js'
import {
  assertNoDuplicateOrganizationIds,
  getActiveOrganizations,
  mapToActiveOrganizations,
  parseOrganizationsResponse,
} from '../services/zohoOrganizationsService.js'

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

function jsonResponse(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }))
}

test('parseOrganizationsResponse: all active organizations are included', () => {
  const records = parseOrganizationsResponse({
    organizations: [
      { organization_id: '1', name: 'Org A', currency_code: 'LKR', is_org_active: true },
      { organization_id: '2', name: 'Org B', currency_code: 'USD', is_org_active: true },
    ],
  })
  assert.equal(records.length, 2)
})

test('mapToActiveOrganizations: inactive organizations are excluded', () => {
  const records = parseOrganizationsResponse({
    organizations: [
      { organization_id: '1', name: 'Org A', currency_code: 'LKR', is_org_active: true },
      { organization_id: '2', name: 'Org B', currency_code: 'LKR', is_org_active: false },
    ],
  })
  const active = mapToActiveOrganizations(records)
  assert.equal(active.length, 1)
  assert.equal(active[0].organizationId, '1')
})

test('mapToActiveOrganizations: a newly-active organization on a later call is included', () => {
  const first = mapToActiveOrganizations(
    parseOrganizationsResponse({
      organizations: [{ organization_id: '1', name: 'Org A', currency_code: 'LKR', is_org_active: true }],
    }),
  )
  const second = mapToActiveOrganizations(
    parseOrganizationsResponse({
      organizations: [
        { organization_id: '1', name: 'Org A', currency_code: 'LKR', is_org_active: true },
        { organization_id: '2', name: 'Org B (newly active)', currency_code: 'LKR', is_org_active: true },
      ],
    }),
  )
  assert.equal(first.length, 1)
  assert.equal(second.length, 2)
})

test('assertNoDuplicateOrganizationIds: throws on a duplicate organization_id', () => {
  const records = parseOrganizationsResponse({
    organizations: [
      { organization_id: '1', name: 'Org A', currency_code: 'LKR', is_org_active: true },
      { organization_id: '1', name: 'Org A (dup)', currency_code: 'LKR', is_org_active: true },
    ],
  })
  assert.throws(() => assertNoDuplicateOrganizationIds(records), ZohoBooksApiError)
})

test('an empty organization list is a valid, successful result (not an error)', () => {
  const records = parseOrganizationsResponse({ organizations: [] })
  assert.doesNotThrow(() => assertNoDuplicateOrganizationIds(records))
  assert.deepEqual(mapToActiveOrganizations(records), [])
})

test('parseOrganizationsResponse: throws on a missing or empty currency_code rather than defaulting to LKR', () => {
  assert.throws(
    () =>
      parseOrganizationsResponse({
        organizations: [{ organization_id: '1', name: 'Org A', currency_code: '', is_org_active: true }],
      }),
    ZohoBooksApiError,
  )
  assert.throws(
    () =>
      parseOrganizationsResponse({
        organizations: [{ organization_id: '1', name: 'Org A', is_org_active: true }],
      }),
    ZohoBooksApiError,
  )
})

test('parseOrganizationsResponse: throws on a malformed/unexpected response shape', () => {
  assert.throws(() => parseOrganizationsResponse({}), ZohoBooksApiError)
  assert.throws(() => parseOrganizationsResponse({ organizations: 'not-an-array' }), ZohoBooksApiError)
  assert.throws(
    () => parseOrganizationsResponse({ organizations: [{ organization_id: '1' }] }),
    ZohoBooksApiError,
  )
})

test('getActiveOrganizations: propagates an upstream failure rather than returning an empty success', async () => {
  const { tokenManager, record } = makeConnectedSession()
  await assert.rejects(
    withMockedFetch(
      (async () => new Response('', { status: 500 })) as typeof fetch,
      () => getActiveOrganizations(tokenManager, record.id),
    ),
    ZohoBooksApiError,
  )
})

test('getActiveOrganizations: end-to-end happy path returns only active organizations with Zoho-reported currencies', async () => {
  const { tokenManager, record } = makeConnectedSession()
  const result = await withMockedFetch(
    (async () =>
      jsonResponse({
        code: 0,
        organizations: [
          { organization_id: '945569405', name: 'Asiana Mart Pvt Ltd', currency_code: 'lkr', is_org_active: true },
          { organization_id: '2', name: 'Inactive Org', currency_code: 'LKR', is_org_active: false },
        ],
      })) as typeof fetch,
    () => getActiveOrganizations(tokenManager, record.id),
  )
  assert.equal(result.length, 1)
  assert.deepEqual(result[0], {
    organizationId: '945569405',
    organizationName: 'Asiana Mart Pvt Ltd',
    currencyCode: 'LKR',
  })
})
