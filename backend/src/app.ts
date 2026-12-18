import express, { type Express } from 'express'
import type { AppEnv } from './types/env.types.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'
import { requestLogger } from './middleware/requestLogger.js'
import { restrictedCors } from './middleware/restrictedCors.js'
import { securityHeaders } from './middleware/securityHeaders.js'
import { sessionMiddleware } from './middleware/session.js'
import { noStore } from './middleware/noStore.js'
import { createCallbackHandler } from './routes/auth.routes.js'
import { createApiRouter } from './routes/index.js'
import { ZohoTokenManager } from './services/zohoTokenManager.js'

const JSON_BODY_LIMIT = '100kb'

/**
 * Builds the Express application. Does not start listening; `server.ts`
 * owns the actual `listen()` call and lifecycle so the app itself stays
 * easy to import into tests.
 */
export function createApp(env: AppEnv): Express {
  const app = express()

  // One token manager per running app/env — its in-flight and cooldown
  // bookkeeping is per-session internally, so a single instance safely
  // serves every session this process handles.
  const tokenManager = new ZohoTokenManager(env)

  app.disable('x-powered-by')
  app.use(requestLogger)
  app.use(securityHeaders)
  app.use(restrictedCors(env.frontendOrigin))
  app.use(express.json({ limit: JSON_BODY_LIMIT }))
  app.use(sessionMiddleware(env.nodeEnv))

  // Registered outside the `/api` prefix to match the exact Zoho-registered
  // redirect URI (`http://localhost:5199/oauthCallback`, proxied through to
  // this backend path with no `/api` segment).
  app.get('/oauthCallback', noStore, createCallbackHandler(env))

  app.use('/api', createApiRouter(env, tokenManager))

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
