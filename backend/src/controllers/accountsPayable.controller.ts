import type { Request, Response } from 'express'
import { HttpError } from '../utils/httpError.js'
import { sendSuccess } from '../utils/apiResponse.js'
import { sessionStore } from '../services/sessionStore.js'
import { getConsolidatedAccountsPayableReportDeduped } from '../services/zohoAccountsPayableReportService.js'
import { mapZohoBooksError } from './organizations.controller.js'
import type { ZohoTokenManager } from '../services/zohoTokenManager.js'

/**
 * Historical date-range retrieval was never verified against the live
 * Chart of Accounts list endpoint (it did not honor the attempted
 * parameters during Postman verification) and is explicitly out of scope
 * for this phase. Rather than silently ignoring a `from_date`/`to_date`
 * query parameter — which would let a caller believe it had an effect —
 * this rejects the request outright when either is present.
 */
const UNSUPPORTED_DATE_PARAMS = ['from_date', 'to_date', 'date', 'as_of_date']

export function createGetAccountsPayableReportHandler(tokenManager: ZohoTokenManager) {
  return async (req: Request, res: Response): Promise<void> => {
    const requestedDateParam = UNSUPPORTED_DATE_PARAMS.find((name) => name in req.query)
    if (requestedDateParam) {
      throw new HttpError(
        400,
        'historical_date_range_unsupported',
        `This endpoint does not support historical date-range retrieval (received "${requestedDateParam}"). It always returns Zoho's current Closing Balance at retrieval time.`,
      )
    }

    const sessionId = req.session!.id

    let report
    try {
      report = await getConsolidatedAccountsPayableReportDeduped(tokenManager, sessionId)
    } catch (err) {
      throw mapZohoBooksError(err)
    }

    // Never return a completed financial response after the session that
    // requested it has since been invalidated (disconnected, expired, or
    // replaced) — the computed report is discarded, not sent.
    if (!sessionStore.get(sessionId)) {
      throw new HttpError(
        401,
        'session_ended',
        'The session ended before this request completed.',
      )
    }

    sendSuccess(res, report)
  }
}
