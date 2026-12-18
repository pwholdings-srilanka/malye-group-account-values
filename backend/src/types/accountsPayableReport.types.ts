export type OrganizationReportStatus = 'success' | 'failed' | 'unavailable'

export interface OrganizationAccountsPayableRecord {
  organizationId: string
  organizationName: string
  currency: string
  accountId: string | null
  accountName: string | null
  /** `null` whenever `status !== 'success'` — never coerced to `0`. */
  balance: number | null
  status: OrganizationReportStatus
  lastUpdated: string
  errorMessage?: string
}

export interface ConsolidatedAccountsPayableSummary {
  total: number | null
  reportingCurrency: string | null
  hasCurrencyMismatch: boolean
  currenciesFound: string[]
  totalOrganizations: number
  successfulCount: number
  failedCount: number
  unavailableCount: number
  missingBalanceCount: number
  isComplete: boolean
}

export const BALANCE_SOURCE = 'zoho_chart_of_accounts_closing_balance' as const

export interface ConsolidatedAccountsPayableReport {
  accountName: string
  balanceSource: typeof BALANCE_SOURCE
  reportingCurrency: string | null
  organizations: OrganizationAccountsPayableRecord[]
  summary: ConsolidatedAccountsPayableSummary
  generatedAt: string
  isComplete: boolean
  warnings: string[]
}
