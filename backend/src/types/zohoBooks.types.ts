/** Raw Zoho Books Organizations API record, before validation. */
export interface ZohoOrganizationApiRecord {
  organization_id?: unknown
  name?: unknown
  currency_code?: unknown
  is_org_active?: unknown
  [key: string]: unknown
}

export interface ZohoOrganizationsApiResponse {
  code?: unknown
  message?: unknown
  organizations?: unknown
  page_context?: unknown
}

/** Validated, de-duplicated, active-only organization. */
export interface ZohoOrganization {
  organizationId: string
  organizationName: string
  currencyCode: string
}

/** Raw Chart of Accounts list-item record, before validation. */
export interface ZohoChartOfAccountRecord {
  account_id?: unknown
  account_name?: unknown
  account_type?: unknown
  is_active?: unknown
  [key: string]: unknown
}

export interface ZohoChartOfAccountsListResponse {
  code?: unknown
  message?: unknown
  chartofaccounts?: unknown
  page_context?: unknown
}

/** Raw Chart of Accounts detail (account-by-id) record, before validation. */
export interface ZohoChartOfAccountDetail {
  account_id?: unknown
  account_name?: unknown
  account_type?: unknown
  is_active?: unknown
  closing_balance?: unknown
  current_balance?: unknown
  isdebit?: unknown
  [key: string]: unknown
}

export interface ZohoChartOfAccountDetailResponse {
  code?: unknown
  message?: unknown
  chart_of_account?: unknown
}

export const ACCOUNTS_PAYABLE_ACCOUNT_NAME = 'Accounts Payable'
export const ACCOUNTS_PAYABLE_ACCOUNT_TYPE = 'accounts_payable'
