import { Router } from 'express'
import type { AppEnv } from '../types/env.types.js'
import type { ZohoTokenManager } from '../services/zohoTokenManager.js'
import { createAccountsPayableRouter } from './accountsPayable.routes.js'
import { createAuthRouter } from './auth.routes.js'
import { healthRouter } from './health.routes.js'
import { createOrganizationsRouter } from './organizations.routes.js'

export function createApiRouter(env: AppEnv, tokenManager: ZohoTokenManager): Router {
  const apiRouter = Router()

  apiRouter.use(healthRouter)
  apiRouter.use(createAuthRouter(env, tokenManager))
  apiRouter.use(createOrganizationsRouter(tokenManager))
  apiRouter.use(createAccountsPayableRouter(tokenManager))

  return apiRouter
}
