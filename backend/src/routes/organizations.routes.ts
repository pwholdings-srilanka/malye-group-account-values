import { Router } from 'express'
import { createGetOrganizationsHandler } from '../controllers/organizations.controller.js'
import { requireZohoSession } from '../middleware/requireZohoSession.js'
import { noStore } from '../middleware/noStore.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import type { ZohoTokenManager } from '../services/zohoTokenManager.js'

/** Live, authenticated Zoho Books organization retrieval (Phase 9.4). */
export function createOrganizationsRouter(tokenManager: ZohoTokenManager): Router {
  const router = Router()

  router.get(
    '/organizations',
    noStore,
    requireZohoSession,
    asyncHandler(createGetOrganizationsHandler(tokenManager)),
  )

  return router
}
