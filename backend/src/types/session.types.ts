export interface ZohoTokenRecord {
  accessToken: string
  /** `null` when Zoho did not return a refresh token (see docs/known-limitations). */
  refreshToken: string | null
  apiDomain: string
  accessTokenExpiresAt: number
}

export interface RenewalErrorInfo {
  code: string
  message: string
  permanent: boolean
  at: number
}

export interface SessionRecord {
  id: string
  createdAt: number
  lastAccessedAt: number
  zoho: ZohoTokenRecord | null
  /** Set once a renewal attempt is classified as permanent (e.g. a revoked
   * refresh token) so further automatic attempts stop for this session. */
  renewalDisabled: boolean
  lastRenewalError: RenewalErrorInfo | null
  lastSuccessfulRenewalAt: number | null
}

export interface PendingOAuthState {
  sessionId: string
  createdAt: number
  used: boolean
}
