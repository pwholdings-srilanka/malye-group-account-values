import type { Response } from 'express'
import type { ApiResponse } from '../types/apiResponse.types.js'

export function sendSuccess<T>(res: Response, data: T, status = 200): void {
  const body: ApiResponse<T> = { success: true, data }
  res.status(status).json(body)
}

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
): void {
  const body: ApiResponse<never> = { success: false, error: { code, message } }
  res.status(status).json(body)
}
