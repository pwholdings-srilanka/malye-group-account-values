import { zohoBooksGet, ZohoBooksApiError } from './zohoBooksClient.js'
import { getActiveOrganizations } from './zohoOrganizationsService.js'
import { buildConsolidatedSummary } from '../utils/financialCalculations.js'
import type { ZohoTokenManager } from './zohoTokenManager.js'
import {
  ACCOUNTS_PAYABLE_ACCOUNT_NAME,
  ACCOUNTS_PAYABLE_ACCOUNT_TYPE,
  type ZohoChartOfAccountDetail,
  type ZohoChartOfAccountDetailResponse,
  type ZohoChartOfAccountRecord,
  type ZohoChartOfAccountsListResponse,
  type ZohoOrganization,
} from '../types/zohoBooks.types.js'
import {
  BALANCE_SOURCE,
  type ConsolidatedAccountsPayableReport,
  type OrganizationAccountsPayableRecord,
} from '../types/accountsPayableReport.types.js'

const BALANCE_FETCH_CONCURRENCY = 3
const MAX_LIST_PAGES = 20

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

type ValidatedChartOfAccountRecord = ZohoChartOfAccountRecord & {
  account_id: string
  account_name: string
  account_type: string
}

function isValidChartOfAccountRecord(value: unknown): value is ValidatedChartOfAccountRecord {
  if (!isRecord(value)) return false
  return (
    typeof value.account_id === 'string' &&
    value.account_id.length > 0 &&
    typeof value.account_name === 'string' &&
    typeof value.account_type === 'string'
  )
}

/**
 * Converts a closing balance and its debit/credit flag into the signed
 * balance convention used throughout this application: credit balances
 * are positive, debit balances are negative. `-0` is normalized to `0` so
 * a valid zero balance never compares unequal to `0`.
 */
export function toSignedBalance(closingBalance: number, isDebit: boolean): number {
  const magnitude = Math.abs(closingBalance)
  const signed = isDebit ? -magnitude : magnitude
  return signed === 0 ? 0 : signed
}

export interface AccountDiscoveryResult {
  accountId: string | null
  accountName: string | null
  status: 'found' | 'not_found' | 'ambiguous' | 'inactive' | 'wrong_type'
  reason?: string
}

/**
 * Lists an organization's Chart of Accounts filtered to the verified
 * Accounts Payable account name, following pagination
 * (`page_context.has_more_page`) up to a sane bound, and identifies
 * exactly one matching active `accounts_payable`-type account. Never
 * blindly picks the first result when more than one candidate matches.
 */
export async function discoverAccountsPayableAccount(
  tokenManager: ZohoTokenManager,
  sessionId: string,
  organizationId: string,
  signal?: AbortSignal,
): Promise<AccountDiscoveryResult> {
  const candidates: ValidatedChartOfAccountRecord[] = []
  let page = 1

  for (;;) {
    const path = `/books/v3/chartofaccounts?organization_id=${encodeURIComponent(
      organizationId,
    )}&account_name=${encodeURIComponent(ACCOUNTS_PAYABLE_ACCOUNT_NAME)}&page=${page}`

    const payload = await zohoBooksGet<ZohoChartOfAccountsListResponse>(
      tokenManager,
      sessionId,
      path,
      { signal },
    )

    if (!Array.isArray(payload.chartofaccounts)) {
      throw new ZohoBooksApiError(
        'malformed_response',
        'Unexpected response structure from the Chart of Accounts API.',
      )
    }

    for (const record of payload.chartofaccounts) {
      if (!isValidChartOfAccountRecord(record)) {
        throw new ZohoBooksApiError(
          'malformed_response',
          'The Chart of Accounts API returned a record missing required fields.',
        )
      }
      if (record.account_name === ACCOUNTS_PAYABLE_ACCOUNT_NAME) {
        candidates.push(record)
      }
    }

    const pageContext = payload.page_context
    const hasMore = isRecord(pageContext) && pageContext.has_more_page === true
    if (!hasMore || page >= MAX_LIST_PAGES) break
    page += 1
  }

  if (candidates.length === 0) {
    return {
      accountId: null,
      accountName: null,
      status: 'not_found',
      reason: `No account named "${ACCOUNTS_PAYABLE_ACCOUNT_NAME}" was found for this organization.`,
    }
  }

  const activeCandidates = candidates.filter((c) => c.is_active !== false)
  if (activeCandidates.length === 0) {
    return {
      accountId: null,
      accountName: null,
      status: 'inactive',
      reason: `The "${ACCOUNTS_PAYABLE_ACCOUNT_NAME}" account found for this organization is inactive.`,
    }
  }

  if (activeCandidates.length > 1) {
    return {
      accountId: null,
      accountName: null,
      status: 'ambiguous',
      reason: `Multiple active accounts named "${ACCOUNTS_PAYABLE_ACCOUNT_NAME}" were found for this organization; cannot unambiguously select one.`,
    }
  }

  const account = activeCandidates[0]
  const normalizedType = account.account_type.toLowerCase()
  if (normalizedType !== ACCOUNTS_PAYABLE_ACCOUNT_TYPE) {
    return {
      accountId: null,
      accountName: null,
      status: 'wrong_type',
      reason: `The matched account has account_type "${account.account_type}", not "${ACCOUNTS_PAYABLE_ACCOUNT_TYPE}".`,
    }
  }

  return { accountId: account.account_id, accountName: account.account_name, status: 'found' }
}

export interface ClosingBalanceResult {
  balance: number
  isDebit: boolean
}

function isValidDetail(value: unknown): value is ZohoChartOfAccountDetail & {
  account_id: string
  account_type: string
  closing_balance: number
  isdebit: boolean
} {
  if (!isRecord(value)) return false
  return (
    typeof value.account_id === 'string' &&
    typeof value.account_type === 'string' &&
    typeof value.closing_balance === 'number' &&
    Number.isFinite(value.closing_balance) &&
    typeof value.isdebit === 'boolean'
  )
}

/**
 * Retrieves and validates the Accounts Payable account's Closing Balance.
 * Uses `chart_of_account.closing_balance` exclusively — never
 * `current_balance` as a fallback. Validates the returned account id
 * matches the one requested, the account type and active status, and that
 * `closing_balance`/`isdebit` are the expected, finite types before
 * trusting the value.
 */
export async function getAccountsPayableClosingBalance(
  tokenManager: ZohoTokenManager,
  sessionId: string,
  organizationId: string,
  accountId: string,
  signal?: AbortSignal,
): Promise<ClosingBalanceResult> {
  const path = `/books/v3/chartofaccounts/${encodeURIComponent(
    accountId,
  )}?organization_id=${encodeURIComponent(organizationId)}`

  const payload = await zohoBooksGet<ZohoChartOfAccountDetailResponse>(
    tokenManager,
    sessionId,
    path,
    { signal },
  )

  const detail = payload.chart_of_account
  if (!isValidDetail(detail)) {
    throw new ZohoBooksApiError(
      'malformed_response',
      'The Chart of Accounts detail API did not return a valid closing_balance/isdebit for this account.',
    )
  }

  if (detail.account_id !== accountId) {
    throw new ZohoBooksApiError(
      'malformed_response',
      'The Chart of Accounts detail API returned a different account than requested.',
    )
  }

  if (detail.account_type.toLowerCase() !== ACCOUNTS_PAYABLE_ACCOUNT_TYPE) {
    throw new ZohoBooksApiError(
      'malformed_response',
      `The account's type changed to "${detail.account_type}" between discovery and retrieval.`,
    )
  }

  if (detail.is_active === false) {
    throw new ZohoBooksApiError(
      'malformed_response',
      'The Accounts Payable account became inactive between discovery and retrieval.',
    )
  }

  return { balance: toSignedBalance(detail.closing_balance, detail.isdebit), isDebit: detail.isdebit }
}

async function runWithConcurrencyLimit<TInput, TOutput>(
  items: readonly TInput[],
  limit: number,
  worker: (item: TInput) => Promise<TOutput>,
): Promise<TOutput[]> {
  const results: TOutput[] = new Array(items.length)
  let nextIndex = 0

  async function runNext(): Promise<void> {
    const currentIndex = nextIndex
    nextIndex += 1
    if (currentIndex >= items.length) return
    results[currentIndex] = await worker(items[currentIndex])
    await runNext()
  }

  const workerCount = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: workerCount }, () => runNext()))
  return results
}

function describeError(err: unknown): string {
  if (err instanceof ZohoBooksApiError) return err.message
  if (err instanceof Error) return err.message
  return 'An unknown error occurred while retrieving Accounts Payable data.'
}

async function resolveOrganization(
  tokenManager: ZohoTokenManager,
  sessionId: string,
  org: ZohoOrganization,
  signal: AbortSignal | undefined,
  nowIso: string,
): Promise<OrganizationAccountsPayableRecord> {
  const base = {
    organizationId: org.organizationId,
    organizationName: org.organizationName,
    currency: org.currencyCode,
    lastUpdated: nowIso,
  }

  try {
    const discovery = await discoverAccountsPayableAccount(
      tokenManager,
      sessionId,
      org.organizationId,
      signal,
    )

    if (discovery.status !== 'found' || !discovery.accountId) {
      return {
        ...base,
        accountId: null,
        accountName: null,
        balance: null,
        status: 'unavailable',
        errorMessage: discovery.reason ?? 'The Accounts Payable account could not be identified.',
      }
    }

    const closing = await getAccountsPayableClosingBalance(
      tokenManager,
      sessionId,
      org.organizationId,
      discovery.accountId,
      signal,
    )

    return {
      ...base,
      accountId: discovery.accountId,
      accountName: discovery.accountName,
      balance: closing.balance,
      status: 'success',
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    if (err instanceof ZohoBooksApiError && err.kind === 'permission_denied') {
      return {
        ...base,
        accountId: null,
        accountName: null,
        balance: null,
        status: 'unavailable',
        errorMessage: 'This organization denied access to the connected Zoho account.',
      }
    }
    return {
      ...base,
      accountId: null,
      accountName: null,
      balance: null,
      status: 'failed',
      errorMessage: describeError(err),
    }
  }
}

/**
 * Orchestrates the full dynamic workflow: discover active organizations,
 * then for each one discover its Accounts Payable account and retrieve
 * its Closing Balance, bounded to `BALANCE_FETCH_CONCURRENCY` organizations
 * at a time (chosen conservatively given the ~2 Zoho requests/organization
 * this performs). One organization's failure never cancels the others —
 * each is resolved independently and reported with its own status.
 */
export async function getConsolidatedAccountsPayableReport(
  tokenManager: ZohoTokenManager,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ConsolidatedAccountsPayableReport> {
  // A failed organization-discovery call is never silently treated as an
  // empty report — it propagates as a thrown error to the controller.
  const organizations = await getActiveOrganizations(tokenManager, sessionId, signal)

  const nowIso = new Date().toISOString()

  const organizationResults = await runWithConcurrencyLimit(
    organizations,
    BALANCE_FETCH_CONCURRENCY,
    (org) => resolveOrganization(tokenManager, sessionId, org, signal, nowIso),
  )

  const { summary, warnings } = buildConsolidatedSummary(organizationResults)

  return {
    accountName: ACCOUNTS_PAYABLE_ACCOUNT_NAME,
    balanceSource: BALANCE_SOURCE,
    reportingCurrency: summary.reportingCurrency,
    organizations: organizationResults,
    summary,
    generatedAt: nowIso,
    isComplete: summary.isComplete,
    warnings,
  }
}

/**
 * Per-session in-flight report de-duplication: a second concurrent
 * request for the same authenticated session reuses the first request's
 * in-progress promise instead of starting a duplicate, Zoho-hammering
 * workflow. Different sessions are never shared or blocked by this.
 */
const inFlightReports = new Map<string, Promise<ConsolidatedAccountsPayableReport>>()

export function getConsolidatedAccountsPayableReportDeduped(
  tokenManager: ZohoTokenManager,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ConsolidatedAccountsPayableReport> {
  const existing = inFlightReports.get(sessionId)
  if (existing) return existing

  const task = getConsolidatedAccountsPayableReport(tokenManager, sessionId, signal).finally(
    () => {
      inFlightReports.delete(sessionId)
    },
  )
  inFlightReports.set(sessionId, task)
  return task
}
