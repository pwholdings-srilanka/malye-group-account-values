import { Router } from 'express'
import { createGetAccountsPayableReportHandler } from '../controllers/accountsPayable.controller.js'
import { requireZohoSession } from '../middleware/requireZohoSession.js'
import { noStore } from '../middleware/noStore.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import type { ZohoTokenManager } from '../services/zohoTokenManager.js'

/** Live, authenticated consolidated Accounts Payable report (Phase 9.4). */
export function createAccountsPayableRouter(tokenManager: ZohoTokenManager): Router {
  const router = Router()

  router.get(
    '/accounts-payable/report',
    noStore,
    requireZohoSession,
    asyncHandler(createGetAccountsPayableReportHandler(tokenManager)),
  )

  return router
}
