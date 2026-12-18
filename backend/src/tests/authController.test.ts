import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Request, Response } from 'express'
import { createStatusHandler } from '../controllers/auth.controller.js'
import { sessionStore } from '../services/sessionStore.js'
import type { GetAccessTokenResult, ZohoTokenManager } from '../services/zohoTokenManager.js'

interface FakeResponse {
  statusCode: number
  body: unknown
}

function fakeRes(): { res: Response; captured: FakeResponse } {
  const captured: FakeResponse = { statusCode: 0, body: undefined }
  const res = {
    status(code: number) {
      captured.statusCode = code
      return res
    },
    json(body: unknown) {
      captured.body = body
      return res
    },
  } as unknown as Response
  return { res, captured }
}

test('status handler reports a clean "not connected" state when the session is destroyed mid-request (Phase 9.3.1 §10)', async () => {
  const record = sessionStore.create()
  sessionStore.setZohoTokens(record.id, {
    accessToken: 'old-token',
    refreshToken: 'refresh',
    accessTokenExpiresAt: Date.now() + 10 * 60 * 1000,
    apiDomain: 'https://www.zohoapis.com',
  })

  // Simulates a disconnect racing with and winning against an in-flight
  // `getValidAccessToken` call for the same request.
  const racingTokenManager = {
    getValidAccessToken: async (sessionId: string): Promise<GetAccessTokenResult> => {
      sessionStore.destroy(sessionId)
      return {
        ok: false,
        code: 'no_session',
        permanent: false,
        message: 'The session ended before token renewal completed.',
      }
    },
  } as unknown as ZohoTokenManager

  const handler = createStatusHandler(racingTokenManager)
  const req = { session: sessionStore.get(record.id) } as unknown as Request
  const { res, captured } = fakeRes()

  await handler(req, res)

  const body = captured.body as {
    data: {
      connected: boolean
      accessTokenExpiresAt: string | null
      reconnectRequired: boolean
      renewalStatus: string
    }
  }
  assert.equal(body.data.connected, false)
  assert.equal(body.data.accessTokenExpiresAt, null)
  assert.equal(body.data.reconnectRequired, false)
  assert.equal(body.data.renewalStatus, 'idle')
})

test('status handler reports connected using live session data when the session still exists', async () => {
  const record = sessionStore.create()
  const expiresAt = Date.now() + 10 * 60 * 1000
  sessionStore.setZohoTokens(record.id, {
    accessToken: 'current-token',
    refreshToken: 'refresh',
    accessTokenExpiresAt: expiresAt,
    apiDomain: 'https://www.zohoapis.com',
  })

  const healthyTokenManager = {
    getValidAccessToken: async (): Promise<GetAccessTokenResult> => ({
      ok: true,
      accessToken: 'current-token',
      apiDomain: 'https://www.zohoapis.com',
      accessTokenExpiresAt: expiresAt,
      renewed: false,
    }),
  } as unknown as ZohoTokenManager

  const handler = createStatusHandler(healthyTokenManager)
  const req = { session: sessionStore.get(record.id) } as unknown as Request
  const { res, captured } = fakeRes()

  await handler(req, res)

  const body = captured.body as { data: { connected: boolean; autoRenewalAvailable: boolean } }
  assert.equal(body.data.connected, true)
  assert.equal(body.data.autoRenewalAvailable, true)
})
