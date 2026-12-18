import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OAuthStateStore } from '../services/oauthStateStore.js'

test('issues a state bound to the session and consumes it successfully once', () => {
  const store = new OAuthStateStore()
  const state = store.issue('session-1')
  assert.equal(store.consume(state, 'session-1'), 'session-1')
})

test('rejects replay: a state can only be consumed once', () => {
  const store = new OAuthStateStore()
  const state = store.issue('session-1')
  store.consume(state, 'session-1')
  assert.equal(store.consume(state, 'session-1'), null)
})

test('rejects a state bound to a different session', () => {
  const store = new OAuthStateStore()
  const state = store.issue('session-1')
  assert.equal(store.consume(state, 'session-2'), null)
})

test('rejects a missing or unknown state', () => {
  const store = new OAuthStateStore()
  assert.equal(store.consume(undefined, 'session-1'), null)
  assert.equal(store.consume('unknown-state', 'session-1'), null)
})

test('rejects an expired state', (t) => {
  const store = new OAuthStateStore()
  const state = store.issue('session-1')
  const realNow = Date.now
  t.mock.method(Date, 'now', () => realNow() + 6 * 60 * 1000)
  assert.equal(store.consume(state, 'session-1'), null)
})

test('cleanupExpired removes only expired entries', (t) => {
  const store = new OAuthStateStore()
  store.issue('session-1')
  const realNow = Date.now
  t.mock.method(Date, 'now', () => realNow() + 6 * 60 * 1000)
  store.cleanupExpired()
  assert.equal(store.size(), 0)
})
