import type { Request, Response } from 'express'
import { HttpError } from '../utils/httpError.js'
import { sendSuccess } from '../utils/apiResponse.js'
import { sessionStore } from '../services/sessionStore.js'
import { getActiveOrganizations } from '../services/zohoOrganizationsService.js'
import { ZohoBooksApiError } from '../services/zohoBooksClient.js'
import type { ZohoTokenManager } from '../services/zohoTokenManager.js'

/** Maps a `ZohoBooksApiError` to a safe HTTP status/code pair. */
export function mapZohoBooksError(err: unknown): HttpError {
  if (err instanceof ZohoBooksApiError) {
    switch (err.kind) {
      case 'no_session':
        return new HttpError(401, 'not_authenticated', err.message)
      case 'auth_failed':
        return new HttpError(401, 'auth_failed', err.message)
      case 'permission_denied':
        return new HttpError(403, 'permission_denied', err.message)
      case 'rate_limited':
        return new HttpError(503, 'rate_limited', err.message)
      case 'untrusted_domain':
      case 'invalid_path':
      case 'malformed_response':
      case 'upstream_error':
        return new HttpError(502, 'zoho_upstream_error', err.message)
      case 'network_error':
      case 'timeout':
        return new HttpError(503, 'zoho_unreachable', err.message)
      default:
        return new HttpError(502, 'zoho_upstream_error', err.message)
    }
  }
  if (err instanceof Error) {
    return new HttpError(500, 'internal_error', 'An unexpected error occurred.')
  }
  return new HttpError(500, 'internal_error', 'An unexpected error occurred.')
}

export function createGetOrganizationsHandler(tokenManager: ZohoTokenManager) {
  return async (req: Request, res: Response): Promise<void> => {
    const sessionId = req.session!.id

    let organizations
    try {
      organizations = await getActiveOrganizations(tokenManager, sessionId)
    } catch (err) {
      throw mapZohoBooksError(err)
    }

    // Never return a completed financial/organization response after the
    // session that requested it has since been invalidated (disconnected,
    // expired, or replaced).
    if (!sessionStore.get(sessionId)) {
      throw new HttpError(
        401,
        'session_ended',
        'The session ended before this request completed.',
      )
    }

    sendSuccess(res, { organizations })
  }
}
