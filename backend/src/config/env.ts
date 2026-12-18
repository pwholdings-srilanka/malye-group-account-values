import type { AppEnv } from '../types/env.types.js'

/**
 * Raised when required backend environment configuration is missing or
 * fails validation. The message names only which variable is wrong, never
 * its value, so secrets are never echoed back in logs or thrown errors.
 */
export class EnvConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EnvConfigError'
  }
}

const REQUIRED_VARS = [
  'PORT',
  'FRONTEND_ORIGIN',
  'ZOHO_CLIENT_ID',
  'ZOHO_CLIENT_SECRET',
  'ZOHO_REDIRECT_URI',
  'ZOHO_AUTHORIZATION_ENDPOINT',
  'ZOHO_TOKEN_ENDPOINT',
  'ZOHO_SCOPE',
  'SESSION_SECRET',
] as const

const MIN_SESSION_SECRET_LENGTH = 32

function requireVar(
  env: NodeJS.ProcessEnv,
  name: (typeof REQUIRED_VARS)[number],
): string {
  const value = env[name]
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EnvConfigError(
      `Missing required backend environment variable: ${name}. Define it in backend/.env (see backend/.env.example).`,
    )
  }
  return value.trim()
}

function validateUrl(name: string, value: string, requireHttps = false): void {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new EnvConfigError(`${name} is not a valid URL.`)
  }
  if (requireHttps && url.protocol !== 'https:') {
    throw new EnvConfigError(`${name} must use https.`)
  }
}

function validateNodeEnv(value: string | undefined): AppEnv['nodeEnv'] {
  if (value === 'production' || value === 'test') {
    return value
  }
  return 'development'
}

/**
 * Loads and validates backend configuration from `process.env`. Throws
 * `EnvConfigError` on any missing or invalid value rather than silently
 * defaulting a secret or endpoint.
 */
export function loadAppEnv(
  env: NodeJS.ProcessEnv = process.env,
): AppEnv {
  const values: Record<string, string> = {}
  for (const name of REQUIRED_VARS) {
    values[name] = requireVar(env, name)
  }

  const port = Number(values.PORT)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new EnvConfigError('PORT must be a valid integer between 1 and 65535.')
  }

  validateUrl('FRONTEND_ORIGIN', values.FRONTEND_ORIGIN)
  validateUrl('ZOHO_REDIRECT_URI', values.ZOHO_REDIRECT_URI)
  validateUrl('ZOHO_AUTHORIZATION_ENDPOINT', values.ZOHO_AUTHORIZATION_ENDPOINT, true)
  validateUrl('ZOHO_TOKEN_ENDPOINT', values.ZOHO_TOKEN_ENDPOINT, true)

  if (values.SESSION_SECRET.length < MIN_SESSION_SECRET_LENGTH) {
    throw new EnvConfigError(
      `SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters. Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
    )
  }

  if (values.ZOHO_SCOPE.split(',').map((s) => s.trim()).filter(Boolean).length === 0) {
    throw new EnvConfigError('ZOHO_SCOPE must contain at least one OAuth scope.')
  }

  return {
    port,
    nodeEnv: validateNodeEnv(env.NODE_ENV),
    frontendOrigin: values.FRONTEND_ORIGIN,
    zoho: {
      clientId: values.ZOHO_CLIENT_ID,
      clientSecret: values.ZOHO_CLIENT_SECRET,
      redirectUri: values.ZOHO_REDIRECT_URI,
      authorizationEndpoint: values.ZOHO_AUTHORIZATION_ENDPOINT,
      tokenEndpoint: values.ZOHO_TOKEN_ENDPOINT,
      scope: values.ZOHO_SCOPE,
    },
    sessionSecret: values.SESSION_SECRET,
  }
}
