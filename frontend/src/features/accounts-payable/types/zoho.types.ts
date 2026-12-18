/**
 * Zoho OAuth connection lifecycle.
 * - `renewing`: a session-based silent renewal attempt is in flight; the
 *   previously issued access token is still valid and usable.
 * - `expired`: the access token's `expires_in` window elapsed and no
 *   session-based renewal was ever attempted (the user never granted
 *   `granted_for_session`).
 * - `reconnect-required`: a session-based renewal was attempted but failed
 *   (or the session at Zoho ended) and the access token has since expired;
 *   only a full manual reconnect can recover.
 */
export type ZohoAuthStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'renewing'
  | 'expired'
  | 'reconnect-required'
  | 'error'

/**
 * In-memory OAuth session state. The access token is never persisted to
 * localStorage, source files, or logs.
 */
export interface ZohoAuthState {
  status: ZohoAuthStatus
  accessToken: string | null
  apiDomain: string | null
  expiresAtMs: number | null
  errorMessage: string | null
  /**
   * Whether the user granted `granted_for_session` permission during
   * authorization, allowing a silent session-based renewal attempt before
   * expiry. `false` when absent from the callback (Zoho omits the
   * parameter entirely when not granted).
   */
  grantedForSession: boolean
  /** True only while a renewal attempt is actively in flight. */
  isRenewing: boolean
}

/**
 * Raw organization record returned by GET /books/v3/organizations.
 */
export interface ZohoOrganizationApiRecord {
  organization_id: string
  name: string
  currency_code: string
  is_org_active: boolean
  [key: string]: unknown
}

export interface ZohoOrganizationsApiResponse {
  code: number
  message: string
  organizations: ZohoOrganizationApiRecord[]
}

/**
 * Validated, de-duplicated organization scoped to active orgs only.
 */
export interface ZohoOrganization {
  organizationId: string
  organizationName: string
  currencyCode: string
  isActive: boolean
}

export interface ZohoChartOfAccountRecord {
  account_id: string
  account_name: string
  account_type: string
  is_active?: boolean
  is_system_account?: boolean
  closing_balance?: number
  current_balance?: number
  [key: string]: unknown
}

export interface ZohoChartOfAccountsListResponse {
  code: number
  message: string
  chartofaccounts: ZohoChartOfAccountRecord[]
}

export interface ZohoChartOfAccountDetailResponse {
  code: number
  message: string
  chart_of_account: ZohoChartOfAccountRecord & {
    is_debit_or_credit?: 'debit' | 'credit'
  }
}

export interface ZohoGlClosingBalance {
  closing_balance: number
  isdebit: boolean
}

export interface ZohoRegisterTransactionsResponse {
  code: number
  message: string
  register_transactions: {
    gl_details: unknown[]
    gl_closing_balance: ZohoGlClosingBalance
    report_date?: string
    from_date?: string
    to_date?: string
    [key: string]: unknown
  }
}

/**
 * Outcome of a single Accounts Payable balance retrieval attempt from either
 * balance adapter.
 */
export interface AccountsPayableBalanceResult {
  accountId: string | null
  accountName: string | null
  /** Credit balances are positive; debit balances are negative. */
  balance: number | null
  isDebit: boolean | null
  status: 'success' | 'failed' | 'unavailable'
  errorMessage?: string
}

/**
 * A typed error carrying the originating HTTP status (when known) so callers
 * can distinguish retryable transient failures from permanent ones, and so a
 * generic network TypeError is never conflated with a confirmed HTTP error.
 */
export class ZohoApiError extends Error {
  readonly status: number | null
  readonly isNetworkError: boolean

  constructor(
    message: string,
    options: { status?: number | null; isNetworkError?: boolean } = {},
  ) {
    super(message)
    this.name = 'ZohoApiError'
    this.status = options.status ?? null
    this.isNetworkError = options.isNetworkError ?? false
  }
}
