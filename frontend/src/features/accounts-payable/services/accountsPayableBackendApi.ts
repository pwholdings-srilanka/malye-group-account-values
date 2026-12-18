/**
 * Thin client for the backend's authenticated, read-only Accounts Payable
 * report endpoint (Phase 9.4: `GET /api/accounts-payable/report`). The
 * frontend never talks to Zoho Books directly and never sees a Zoho
 * access/refresh token here — only the backend's already-validated,
 * already-signed-balance report. All requests use the session cookie
 * (`credentials: 'include'`); none carry any OAuth credential.
 */
import type {
  AccountsPayableService,
  ConsolidatedAccountsPayableReport,
  ConsolidatedAccountsPayableSummary,
  DataRetrievalStatus,
  GetConsolidatedReportOptions,
  OrganizationAccountsPayable,
} from '../types'

export type AccountsPayableApiErrorKind =
  | 'auth'
  | 'network'
  | 'validation'
  | 'temporary'
  | 'unknown'

/**
 * Safe, typed error for the Accounts Payable backend API. `status` carries
 * the raw HTTP status (when known) so the existing
 * `shouldRetryAccountsPayableQuery` retry heuristic keeps working
 * unchanged; `kind` is a coarser classification for UI-level messaging.
 * Never constructed with a raw upstream Zoho error string — only the
 * backend's own safe `error.message`.
 */
export class AccountsPayableApiError extends Error {
  readonly status: number | null
  readonly code: string | null
  readonly kind: AccountsPayableApiErrorKind

  constructor(
    message: string,
    options: { status?: number | null; code?: string | null; kind?: AccountsPayableApiErrorKind } = {},
  ) {
    super(message)
    this.name = 'AccountsPayableApiError'
    this.status = options.status ?? null
    this.code = options.code ?? null
    this.kind = options.kind ?? 'unknown'
  }
}

function classifyHttpStatus(status: number): AccountsPayableApiErrorKind {
  if (status === 401 || status === 403) return 'auth'
  if (status === 408 || status === 429 || status >= 500) return 'temporary'
  if (status >= 400) return 'validation'
  return 'unknown'
}

interface ApiSuccess<T> {
  success: true
  data: T
}

interface ApiFailure {
  success: false
  error: { code: string; message: string }
}

interface BackendOrganizationRecord {
  organizationId: string
  organizationName: string
  currency: string
  lastUpdated: string
  accountId: string | null
  accountName: string | null
  balance: number | null
  status: DataRetrievalStatus
  errorMessage?: string
}

interface BackendSummary {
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

interface BackendReport {
  accountName: string
  balanceSource: string
  reportingCurrency: string | null
  organizations: BackendOrganizationRecord[]
  summary: BackendSummary
  generatedAt: string
  isComplete: boolean
  warnings: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidOrganizationRecord(value: unknown): value is BackendOrganizationRecord {
  if (!isRecord(value)) return false
  return (
    typeof value.organizationId === 'string' &&
    typeof value.organizationName === 'string' &&
    typeof value.currency === 'string' &&
    typeof value.lastUpdated === 'string' &&
    (value.accountId === null || typeof value.accountId === 'string') &&
    (value.accountName === null || typeof value.accountName === 'string') &&
    (value.balance === null || typeof value.balance === 'number') &&
    (value.status === 'success' || value.status === 'failed' || value.status === 'unavailable')
  )
}

function isValidSummary(value: unknown): value is BackendSummary {
  if (!isRecord(value)) return false
  return (
    (value.total === null || typeof value.total === 'number') &&
    (value.reportingCurrency === null || typeof value.reportingCurrency === 'string') &&
    typeof value.hasCurrencyMismatch === 'boolean' &&
    Array.isArray(value.currenciesFound) &&
    typeof value.totalOrganizations === 'number' &&
    typeof value.successfulCount === 'number' &&
    typeof value.failedCount === 'number' &&
    typeof value.unavailableCount === 'number' &&
    typeof value.missingBalanceCount === 'number' &&
    typeof value.isComplete === 'boolean'
  )
}

/** Validates the required report fields before anything is trusted. */
function isValidReport(value: unknown): value is BackendReport {
  if (!isRecord(value)) return false
  return (
    typeof value.accountName === 'string' &&
    typeof value.balanceSource === 'string' &&
    (value.reportingCurrency === null || typeof value.reportingCurrency === 'string') &&
    Array.isArray(value.organizations) &&
    value.organizations.every(isValidOrganizationRecord) &&
    isValidSummary(value.summary) &&
    typeof value.generatedAt === 'string' &&
    typeof value.isComplete === 'boolean' &&
    Array.isArray(value.warnings)
  )
}

function mapOrganization(record: BackendOrganizationRecord): OrganizationAccountsPayable {
  return {
    organizationId: record.organizationId,
    organizationName: record.organizationName,
    currency: record.currency,
    accountId: record.accountId ?? '',
    accountName: record.accountName ?? 'Accounts Payable',
    balance: record.balance,
    status: record.status,
    lastUpdated: record.lastUpdated,
    errorMessage: record.errorMessage,
  }
}

function mapSummary(summary: BackendSummary): ConsolidatedAccountsPayableSummary {
  return {
    total: summary.total,
    reportingCurrency: summary.reportingCurrency,
    hasCurrencyMismatch: summary.hasCurrencyMismatch,
    currenciesFound: summary.currenciesFound,
    totalOrganizations: summary.totalOrganizations,
    successfulCount: summary.successfulCount,
    failedCount: summary.failedCount,
    unavailableCount: summary.unavailableCount,
    missingBalanceCount: summary.missingBalanceCount,
    isComplete: summary.isComplete,
  }
}

/** Maps the backend's validated report shape to the frontend's report type. */
export function mapBackendReport(report: BackendReport): ConsolidatedAccountsPayableReport {
  return {
    accountName: report.accountName,
    balanceSource: report.balanceSource,
    reportingCurrency: report.reportingCurrency,
    organizations: report.organizations.map(mapOrganization),
    summary: mapSummary(report.summary),
    generatedAt: report.generatedAt,
    isComplete: report.isComplete,
    warnings: report.warnings,
  }
}

async function parseJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

/**
 * Fetches the live consolidated Accounts Payable report through the
 * authenticated backend session. Never falls back to mock or cached data
 * on any failure — a malformed, unauthenticated, or upstream-failed
 * response always surfaces as a thrown `AccountsPayableApiError`.
 */
export async function fetchAccountsPayableReport(
  signal?: AbortSignal,
): Promise<ConsolidatedAccountsPayableReport> {
  let response: Response
  try {
    response = await fetch('/api/accounts-payable/report', {
      credentials: 'include',
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new AccountsPayableApiError('Unable to reach the backend.', { kind: 'network' })
  }

  const body = await parseJsonSafely(response)
  if (!isRecord(body) || typeof body.success !== 'boolean') {
    throw new AccountsPayableApiError('The backend returned a malformed response.', {
      status: response.status,
      kind: classifyHttpStatus(response.status),
    })
  }

  if (body.success === false) {
    const failure = body as unknown as ApiFailure
    throw new AccountsPayableApiError(failure.error?.message ?? 'The request failed.', {
      status: response.status,
      code: failure.error?.code ?? null,
      kind: classifyHttpStatus(response.status),
    })
  }

  const success = body as unknown as ApiSuccess<unknown>
  if (!isValidReport(success.data)) {
    throw new AccountsPayableApiError(
      'The backend returned a malformed Accounts Payable report.',
      { status: response.status, kind: 'validation' },
    )
  }

  return mapBackendReport(success.data)
}

/**
 * Backend-integrated implementation of `AccountsPayableService` (Phase
 * 9.5). Ignores `GetConsolidatedReportOptions` — the backend always
 * retrieves live balances; there is no client-selectable balance source.
 */
export class BackendAccountsPayableService implements AccountsPayableService {
  async getConsolidatedReport(
    signal?: AbortSignal,
    _options?: GetConsolidatedReportOptions,
  ): Promise<ConsolidatedAccountsPayableReport> {
    return fetchAccountsPayableReport(signal)
  }
}

export const backendAccountsPayableService = new BackendAccountsPayableService()
