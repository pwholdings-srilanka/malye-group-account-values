import type { Request, Response } from 'express'
import type { AppEnv } from '../types/env.types.js'
import { HttpError } from '../utils/httpError.js'
import { sendSuccess } from '../utils/apiResponse.js'
import { oauthStateStore } from '../services/oauthStateStore.js'
import { SESSION_COOKIE_NAME, sessionStore } from '../services/sessionStore.js'
import { getSessionCookieOptions } from '../middleware/session.js'
import { clearCookie, setCookie } from '../utils/cookies.js'
import {
  assertZohoCredentialsConfigured,
  buildAuthorizationUrl,
  exchangeCodeForTokens,
  ZohoCredentialsNotConfiguredError,
  ZohoTokenExchangeError,
} from '../services/zohoOAuthClient.js'
import type { ZohoTokenManager } from '../services/zohoTokenManager.js'

/** Dashboard routes the browser is sent back to after the OAuth round trip. */
const DASHBOARD_PATH = '/'
const CALLBACK_ERROR_QUERY_PARAM = 'zohoAuthError'

function redirectToDashboard(res: Response, env: AppEnv, errorCode?: string): void {
  const url = new URL(DASHBOARD_PATH, env.frontendOrigin)
  if (errorCode) {
    url.searchParams.set(CALLBACK_ERROR_QUERY_PARAM, errorCode)
  }
  res.redirect(302, url.toString())
}

export function createConnectHandler(env: AppEnv) {
  return (req: Request, res: Response): void => {
    try {
      assertZohoCredentialsConfigured(env)
    } catch (err) {
      if (err instanceof ZohoCredentialsNotConfiguredError) {
        throw new HttpError(503, 'zoho_not_configured', err.message)
      }
      throw err
    }

    const session = req.session
    if (!session) {
      throw new HttpError(500, 'session_missing', 'No session was established for this request.')
    }

    const state = oauthStateStore.issue(session.id)
    const authorizationUrl = buildAuthorizationUrl(env, state)

    // `authorizationUrl` is built entirely from our own configured endpoint
    // and parameters (no user-supplied redirect target), so this is not an
    // open redirect: the destination host is always Zoho's own, fixed,
    // configured authorization endpoint.
    res.redirect(302, authorizationUrl)
  }
}

export function createCallbackHandler(env: AppEnv) {
  return async (req: Request, res: Response): Promise<void> => {
    const session = req.session
    if (!session) {
      redirectToDashboard(res, env, 'session_missing')
      return
    }

    const { code, state, error } = req.query

    if (typeof error === 'string' && error.length > 0) {
      // Zoho's documented denial response (e.g. `access_denied`).
      redirectToDashboard(res, env, 'access_denied')
      return
    }

    const boundSessionId = oauthStateStore.consume(
      typeof state === 'string' ? state : undefined,
      session.id,
    )
    if (!boundSessionId) {
      redirectToDashboard(res, env, 'invalid_state')
      return
    }

    if (typeof code !== 'string' || code.length === 0) {
      redirectToDashboard(res, env, 'missing_code')
      return
    }

    try {
      assertZohoCredentialsConfigured(env)
    } catch {
      redirectToDashboard(res, env, 'zoho_not_configured')
      return
    }

    let tokens
    try {
      tokens = await exchangeCodeForTokens(env, code)
    } catch (err) {
      if (err instanceof ZohoTokenExchangeError) {
        // eslint-disable-next-line no-console
        console.error('Zoho token exchange failed:', err.message)
      }
      redirectToDashboard(res, env, 'token_exchange_failed')
      return
    }

    sessionStore.setZohoTokens(session.id, tokens)
    // Regenerate the session id post-authentication to prevent session
    // fixation: the pre-auth id (visible to anything that could have
    // observed the initial, unauthenticated cookie) is invalidated here.
    const fresh = sessionStore.regenerate(session.id)
    setCookie(res, SESSION_COOKIE_NAME, fresh.id, getSessionCookieOptions(env.nodeEnv))

    redirectToDashboard(res, env)
  }
}

export function createStatusHandler(tokenManager: ZohoTokenManager) {
  return async (req: Request, res: Response): Promise<void> => {
    const session = req.session
    const zoho = session?.zoho ?? null

    if (!session || !zoho) {
      sendSuccess(res, {
        connected: false,
        provider: 'zoho-server-oauth',
        accessTokenExpiresAt: null,
        autoRenewalAvailable: false,
        renewalStatus: 'idle',
        lastSuccessfulRenewalAt: null,
        reconnectRequired: false,
        renewalErrorCode: null,
      })
      return
    }

    // Uses the token manager so a near-expiry or already-expired access
    // token is proactively renewed here (subject to its own single-flight
    // and cooldown protections) rather than reported as disconnected
    // before a renewal attempt has even been made.
    const result = await tokenManager.getValidAccessToken(session.id)

    const latestSession = sessionStore.get(session.id)

    if (!latestSession) {
      // The session was destroyed (e.g. a racing disconnect) while this
      // request was resolving its access token. Report a clean
      // "not connected" state rather than a stale snapshot computed from
      // the now-destroyed session's pre-call data.
      sendSuccess(res, {
        connected: false,
        provider: 'zoho-server-oauth',
        accessTokenExpiresAt: null,
        autoRenewalAvailable: false,
        renewalStatus: 'idle',
        lastSuccessfulRenewalAt: null,
        reconnectRequired: false,
        renewalErrorCode: null,
      })
      return
    }

    const latestZoho = latestSession.zoho ?? zoho

    if (result.ok) {
      sendSuccess(res, {
        connected: true,
        provider: 'zoho-server-oauth',
        accessTokenExpiresAt: new Date(result.accessTokenExpiresAt).toISOString(),
        autoRenewalAvailable: latestZoho.refreshToken !== null,
        renewalStatus: result.renewed ? 'renewed' : 'idle',
        lastSuccessfulRenewalAt: latestSession?.lastSuccessfulRenewalAt
          ? new Date(latestSession.lastSuccessfulRenewalAt).toISOString()
          : null,
        reconnectRequired: false,
        renewalErrorCode: null,
      })
      return
    }

    // A temporary failure (network error, cooldown, rate limit) with no
    // usable token left is reported as "not currently connected" but
    // explicitly NOT permanent — the frontend should not treat this the
    // same as a revoked/expired-with-no-refresh-token case.
    sendSuccess(res, {
      connected: false,
      provider: 'zoho-server-oauth',
      accessTokenExpiresAt: new Date(latestZoho.accessTokenExpiresAt).toISOString(),
      autoRenewalAvailable: latestZoho.refreshToken !== null && !result.permanent,
      renewalStatus: result.permanent ? 'failed_permanent' : 'failed_temporary',
      lastSuccessfulRenewalAt: latestSession?.lastSuccessfulRenewalAt
        ? new Date(latestSession.lastSuccessfulRenewalAt).toISOString()
        : null,
      reconnectRequired: result.permanent,
      renewalErrorCode: result.code,
    })
  }
}

export function createDisconnectHandler(env: AppEnv, tokenManager: ZohoTokenManager) {
  return (req: Request, res: Response): void => {
    const session = req.session
    if (session) {
      // eslint-disable-next-line no-console
      console.log(`[zoho-auth] session_invalidated session=${session.id.slice(0, 8)} reason=disconnect`)
      sessionStore.destroy(session.id)
      tokenManager.forget(session.id)
    }
    clearCookie(res, SESSION_COOKIE_NAME, getSessionCookieOptions(env.nodeEnv))

    // Local disconnection only: no Zoho-side revocation request is made
    // here, so this never claims Zoho authorization itself was revoked —
    // only that this backend has forgotten the tokens.
    sendSuccess(res, { disconnected: true, zohoRevoked: false })
  }
}
