import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SessionStore } from '../services/sessionStore.js'

test('creates a session and retrieves it by id', () => {
  const store = new SessionStore()
  const created = store.create()
  const fetched = store.get(created.id)
  assert.equal(fetched?.id, created.id)
  assert.equal(fetched?.zoho, null)
})

test('get() returns null for an unknown or missing id', () => {
  const store = new SessionStore()
  assert.equal(store.get(undefined), null)
  assert.equal(store.get('does-not-exist'), null)
})

test('setZohoTokens attaches tokens to the right session only', () => {
  const store = new SessionStore()
  const a = store.create()
  const b = store.create()
  store.setZohoTokens(a.id, {
    accessToken: 'token',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  })
  assert.equal(store.get(a.id)?.zoho?.accessToken, 'token')
  assert.equal(store.get(b.id)?.zoho, null)
})

test('regenerate issues a new id, invalidates the old one, and carries over tokens', () => {
  const store = new SessionStore()
  const original = store.create()
  store.setZohoTokens(original.id, {
    accessToken: 'token',
    refreshToken: null,
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  })

  const fresh = store.regenerate(original.id)

  assert.notEqual(fresh.id, original.id)
  assert.equal(store.get(original.id), null)
  assert.equal(store.get(fresh.id)?.zoho?.accessToken, 'token')
})

test('destroy removes the session', () => {
  const store = new SessionStore()
  const created = store.create()
  store.destroy(created.id)
  assert.equal(store.get(created.id), null)
})

test('sessions older than the TTL are treated as expired', (t) => {
  const store = new SessionStore()
  const created = store.create()
  const realNow = Date.now
  t.mock.method(Date, 'now', () => realNow() + 13 * 60 * 60 * 1000)
  assert.equal(store.get(created.id), null)
})

test('commitRenewedTokens writes the renewed token and stamps lastSuccessfulRenewalAt', () => {
  const store = new SessionStore()
  const record = store.create()
  const tokens = {
    accessToken: 'renewed',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  }
  const committed = store.commitRenewedTokens(record.id, record, tokens)
  assert.equal(committed, true)
  assert.equal(store.get(record.id)?.zoho?.accessToken, 'renewed')
  assert.ok(store.get(record.id)?.lastSuccessfulRenewalAt)
})

test('commitRenewedTokens refuses to write to a session that was destroyed in the meantime', () => {
  const store = new SessionStore()
  const record = store.create()
  store.destroy(record.id)
  const committed = store.commitRenewedTokens(record.id, record, {
    accessToken: 'renewed',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  })
  assert.equal(committed, false)
  assert.equal(store.get(record.id), null)
})

test('commitRenewedTokens refuses to write to a session that was regenerated (stale record reference) in the meantime', () => {
  const store = new SessionStore()
  const record = store.create()
  const fresh = store.regenerate(record.id)
  const committed = store.commitRenewedTokens(record.id, record, {
    accessToken: 'renewed',
    refreshToken: 'refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  })
  assert.equal(committed, false)
  assert.equal(store.get(fresh.id)?.zoho, null)
})

test('recordRenewalFailure sets renewalDisabled only for a permanent failure', () => {
  const store = new SessionStore()
  const record = store.create()

  const okTemp = store.recordRenewalFailure(record.id, record, {
    code: 'network_error',
    message: 'x',
    permanent: false,
    at: Date.now(),
  })
  assert.equal(okTemp, true)
  assert.equal(store.get(record.id)?.renewalDisabled, false)

  const okPermanent = store.recordRenewalFailure(record.id, record, {
    code: 'invalid_refresh_token',
    message: 'x',
    permanent: true,
    at: Date.now(),
  })
  assert.equal(okPermanent, true)
  assert.equal(store.get(record.id)?.renewalDisabled, true)
})

test('setZohoTokens resets renewalDisabled and lastRenewalError (a fresh full authorization clears prior renewal state)', () => {
  const store = new SessionStore()
  const record = store.create()
  store.recordRenewalFailure(record.id, record, {
    code: 'invalid_refresh_token',
    message: 'x',
    permanent: true,
    at: Date.now(),
  })
  assert.equal(store.get(record.id)?.renewalDisabled, true)

  store.setZohoTokens(record.id, {
    accessToken: 'new',
    refreshToken: 'new-refresh',
    apiDomain: 'https://www.zohoapis.com',
    accessTokenExpiresAt: Date.now() + 3600_000,
  })

  assert.equal(store.get(record.id)?.renewalDisabled, false)
  assert.equal(store.get(record.id)?.lastRenewalError, null)
})
