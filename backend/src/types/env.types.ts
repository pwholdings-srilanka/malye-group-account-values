export interface AppEnv {
  port: number
  nodeEnv: 'development' | 'production' | 'test'
  frontendOrigin: string
  zoho: {
    clientId: string
    clientSecret: string
    redirectUri: string
    authorizationEndpoint: string
    tokenEndpoint: string
    scope: string
  }
  /**
   * Required and length-validated at startup (see `config/env.ts`), but
   * NOT currently used to sign, encrypt, or otherwise protect anything —
   * session ids are already independent 256-bit CSPRNG tokens
   * (`utils/secureToken.ts`), not signed cookies, so there is nothing for
   * this secret to sign. It is reserved for a future session-storage
   * change (e.g. a signed-cookie or shared-store session design) that
   * would need it. Do not assume its presence provides any protection
   * today; the actual session-id unguessability is what the current
   * design relies on. (Phase 9.3.1 §11.)
   */
  sessionSecret: string
}
