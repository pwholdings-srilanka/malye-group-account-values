import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EnvConfigError, loadAppEnv } from '../config/env.js'

const VALID_ENV: NodeJS.ProcessEnv = {
  PORT: '3001',
  NODE_ENV: 'test',
  FRONTEND_ORIGIN: 'http://localhost:5199',
  ZOHO_CLIENT_ID: 'test-client-id',
  ZOHO_CLIENT_SECRET: 'test-client-secret',
  ZOHO_REDIRECT_URI: 'http://localhost:5199/oauthCallback',
  ZOHO_AUTHORIZATION_ENDPOINT: 'https://accounts.zoho.com/oauth/v2/auth',
  ZOHO_TOKEN_ENDPOINT: 'https://accounts.zoho.com/oauth/v2/token',
  ZOHO_SCOPE: 'ZohoBooks.settings.READ,ZohoBooks.accountants.READ',
  SESSION_SECRET: 'a'.repeat(40),
}

test('loadAppEnv loads a valid configuration', () => {
  const env = loadAppEnv(VALID_ENV)
  assert.equal(env.port, 3001)
  assert.equal(env.nodeEnv, 'test')
  assert.equal(env.frontendOrigin, 'http://localhost:5199')
  assert.equal(env.zoho.clientId, 'test-client-id')
  assert.equal(env.zoho.clientSecret, 'test-client-secret')
  assert.equal(env.sessionSecret, VALID_ENV.SESSION_SECRET)
})

test('throws EnvConfigError when a required variable is missing', () => {
  const { ZOHO_CLIENT_SECRET: _omit, ...rest } = VALID_ENV
  assert.throws(() => loadAppEnv(rest), EnvConfigError)
})

test('throws when PORT is not a valid integer', () => {
  assert.throws(
    () => loadAppEnv({ ...VALID_ENV, PORT: 'not-a-number' }),
    EnvConfigError,
  )
  assert.throws(() => loadAppEnv({ ...VALID_ENV, PORT: '0' }), EnvConfigError)
  assert.throws(
    () => loadAppEnv({ ...VALID_ENV, PORT: '70000' }),
    EnvConfigError,
  )
})

test('throws when ZOHO_AUTHORIZATION_ENDPOINT is not https', () => {
  assert.throws(
    () =>
      loadAppEnv({
        ...VALID_ENV,
        ZOHO_AUTHORIZATION_ENDPOINT: 'http://accounts.zoho.com/oauth/v2/auth',
      }),
    EnvConfigError,
  )
})

test('throws when ZOHO_TOKEN_ENDPOINT is not a valid URL', () => {
  assert.throws(
    () => loadAppEnv({ ...VALID_ENV, ZOHO_TOKEN_ENDPOINT: 'not a url' }),
    EnvConfigError,
  )
})

test('throws when FRONTEND_ORIGIN is not a valid URL', () => {
  assert.throws(
    () => loadAppEnv({ ...VALID_ENV, FRONTEND_ORIGIN: 'not a url' }),
    EnvConfigError,
  )
})

test('throws when SESSION_SECRET is too short', () => {
  assert.throws(
    () => loadAppEnv({ ...VALID_ENV, SESSION_SECRET: 'short' }),
    EnvConfigError,
  )
})

test('throws when ZOHO_SCOPE is empty/whitespace', () => {
  assert.throws(
    () => loadAppEnv({ ...VALID_ENV, ZOHO_SCOPE: '   ' }),
    EnvConfigError,
  )
})

test('defaults NODE_ENV to development when absent or unrecognized', () => {
  const { NODE_ENV: _omit, ...rest } = VALID_ENV
  assert.equal(loadAppEnv(rest).nodeEnv, 'development')
  assert.equal(
    loadAppEnv({ ...VALID_ENV, NODE_ENV: 'staging' }).nodeEnv,
    'development',
  )
})

test('never includes the client secret or session secret in a thrown error message', () => {
  try {
    loadAppEnv({ ...VALID_ENV, SESSION_SECRET: 'short' })
    assert.fail('expected loadAppEnv to throw')
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    assert.ok(!message.includes(VALID_ENV.ZOHO_CLIENT_SECRET as string))
    assert.ok(!message.includes('short'))
  }
})
