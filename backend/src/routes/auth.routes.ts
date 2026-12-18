import { Router } from 'express'
import type { AppEnv } from '../types/env.types.js'
import {
  createCallbackHandler,
  createConnectHandler,
  createDisconnectHandler,
  createStatusHandler,
} from '../controllers/auth.controller.js'
import { csrfOriginCheck } from '../middleware/csrfOriginCheck.js'
import { noStore } from '../middleware/noStore.js'
import type { ZohoTokenManager } from '../services/zohoTokenManager.js'

/**
 * Server-based OAuth endpoints (Phase 9.2/9.3). `/oauthCallback` itself is
 * registered separately in `app.ts`, outside this `/api`-mounted router, so
 * its path matches Zoho's exact registered redirect URI.
 */
export function createAuthRouter(env: AppEnv, tokenManager: ZohoTokenManager): Router {
  const router = Router()

  router.get('/auth/zoho/connect', noStore, createConnectHandler(env))
  router.get('/auth/zoho/status', noStore, createStatusHandler(tokenManager))
  router.post(
    '/auth/zoho/disconnect',
    noStore,
    csrfOriginCheck(env.frontendOrigin),
    createDisconnectHandler(env, tokenManager),
  )

  return router
}

export { createCallbackHandler }
