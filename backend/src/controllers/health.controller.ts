import type { Request, Response } from 'express'

/**
 * Returns the exact documented health-check shape. Not wrapped in the
 * standardized `{ success, data }` envelope used elsewhere: this endpoint's
 * response shape is a fixed external contract.
 */
export function getHealth(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    service: 'consolidated-finance-report-backend',
  })
}
