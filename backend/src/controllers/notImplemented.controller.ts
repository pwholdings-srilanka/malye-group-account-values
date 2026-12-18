import type { Request, Response } from 'express'
import { sendError } from '../utils/apiResponse.js'

/**
 * Placeholder for endpoints planned in Phase 9.1 but not implemented until
 * a later phase (OAuth code exchange, organization retrieval, financial
 * report retrieval). Returns 501 so the route scaffold and its wiring can
 * be verified now without any real Zoho call, token handling, or session
 * logic existing yet.
 */
export function notImplemented(name: string) {
  return (_req: Request, res: Response): void => {
    sendError(
      res,
      501,
      'not_implemented',
      `${name} is planned but not implemented until a later phase.`,
    )
  }
}
