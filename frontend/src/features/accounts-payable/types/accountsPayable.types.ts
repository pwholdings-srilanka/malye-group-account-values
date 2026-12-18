/**
 * Represents the retrieval state of an organization's Accounts Payable data.
 * - `success`: Balance was retrieved and is valid (including a valid `0` balance).
 * - `failed`: Retrieval failed due to an API, auth, or network error.
 * - `unavailable`: Organization or account data is not available.
 */
export type DataRetrievalStatus = 'success' | 'failed' | 'unavailable'

/**
 * ISO 4217 currency code (e.g., 'LKR', 'USD', 'SGD').
 * Kept as string to support multi-currency Zoho Books organizations.
 */
export type CurrencyCode = string

/**
 * Accounts Payable balance record for a single Zoho Books organization.
 */
export interface OrganizationAccountsPayable {
  organizationId: string
  organizationName: string
  currency: CurrencyCode
  accountId: string
  accountName: string
  /**
   * Valid Accounts Payable balance in the organization's currency.
   * `null` when status is `failed` or `unavailable` — never coerced to `0`.
   */
  balance: number | null
  status: DataRetrievalStatus
  lastUpdated: string
  errorMessage?: string
}

/**
 * Aggregated validation and status metrics for the consolidated report.
 */
export interface ConsolidatedAccountsPayableSummary {
  /**
   * Sum of all valid organization balances in `reportingCurrency`.
   * `null` when no valid balances exist or when a currency mismatch is detected.
   */
  total: number | null
  reportingCurrency: CurrencyCode | null
  hasCurrencyMismatch: boolean
  currenciesFound: CurrencyCode[]
  totalOrganizations: number
  successfulCount: number
  failedCount: number
  unavailableCount: number
  missingBalanceCount: number
  isComplete: boolean
}

/**
 * Consolidated Accounts Payable report across all configured organizations.
 * Maps directly to the report structure:
 * Account | Total | Company 1 | Company 2 | ... | Company 15
 */
export interface ConsolidatedAccountsPayableReport {
  accountName: string
  reportingCurrency: CurrencyCode | null
  organizations: OrganizationAccountsPayable[]
  summary: ConsolidatedAccountsPayableSummary
  generatedAt: string
  /**
   * Whether every organization in this report retrieved a valid balance.
   * Mirrors `summary.isComplete` but is also carried at the report level
   * because the backend (Phase 9.4) reports it there; kept distinct from a
   * locally filtered subset's own completeness.
   */
  isComplete: boolean
  /**
   * Backend-surfaced warnings that do not map to an existing notice (e.g.
   * numeric-precision issues). Always shown for the full report regardless
   * of the currently selected/filtered organization subset.
   */
  warnings: string[]
  /** Where the balance figures originated, for display/export metadata. */
  balanceSource?: string
}

/**
 * Service contract for fetching consolidated Accounts Payable data.
 * Allows swapping the mock implementation for the Zoho Books API service
 * without modifying UI components or hooks.
 */
export interface GetConsolidatedReportOptions {
  /**
   * Whether to attempt live Accounts Payable balance retrieval for this
   * call. Implementations that have no notion of a configurable balance
   * source (e.g. the mock service) may ignore this.
   */
  fetchBalances?: boolean
}

export interface AccountsPayableService {
  getConsolidatedReport(
    signal?: AbortSignal,
    options?: GetConsolidatedReportOptions,
  ): Promise<ConsolidatedAccountsPayableReport>
}
