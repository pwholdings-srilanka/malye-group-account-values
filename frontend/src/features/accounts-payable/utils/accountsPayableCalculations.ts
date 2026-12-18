import type {
  ConsolidatedAccountsPayableSummary,
  CurrencyCode,
  OrganizationAccountsPayable,
} from '../types'

/**
 * ISO 4217 currencies that do not use 2 minor-unit decimal places. Mirrors
 * the backend's `getCurrencyMinorUnitDecimals` (Phase 9.4) so a locally
 * recalculated selected-organization total uses the same precision rules
 * as the authoritative backend summary.
 */
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF',
  'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
])
const THREE_DECIMAL_CURRENCIES = new Set([
  'BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND',
])

/** Minor-unit decimal places for a given ISO 4217 currency code. */
export function getCurrencyMinorUnitDecimals(currency: CurrencyCode | null): number {
  const normalized = currency?.trim().toUpperCase() ?? ''
  if (ZERO_DECIMAL_CURRENCIES.has(normalized)) return 0
  if (THREE_DECIMAL_CURRENCIES.has(normalized)) return 3
  return 2
}

export interface CurrencyConsistencyResult {
  isConsistent: boolean
  hasCurrencyMismatch: boolean
  reportingCurrency: CurrencyCode | null
  currenciesFound: CurrencyCode[]
}

export interface OrganizationStatusCounts {
  totalOrganizations: number
  successfulCount: number
  failedCount: number
  unavailableCount: number
  missingBalanceCount: number
}

export interface ConsolidatedTotalResult {
  total: number | null
  reportingCurrency: CurrencyCode | null
  hasCurrencyMismatch: boolean
  currenciesFound: CurrencyCode[]
  /** Set when the total was withheld due to an unsafe numeric magnitude. */
  precisionWarning?: string
}

/**
 * Converts a currency amount to integer minor units (e.g., cents) to avoid
 * IEEE-754 floating-point summation drift. Returns `null` when the amount
 * is non-finite or the conversion would exceed `Number.isSafeInteger` —
 * callers must treat that as "cannot be safely totaled", never as `0`.
 */
function toMinorUnits(amount: number, decimals: number): number | null {
  if (!Number.isFinite(amount)) return null
  const factor = 10 ** decimals
  const minorUnits = Math.sign(amount) * Math.round((Math.abs(amount) + Number.EPSILON) * factor)
  return Number.isSafeInteger(minorUnits) ? minorUnits : null
}

/**
 * Converts integer minor units back to a standard currency number.
 */
function fromMinorUnits(minorUnits: number, decimals: number): number {
  return minorUnits / 10 ** decimals
}

/**
 * Returns true when an organization record has a valid, retrievable balance.
 * Distinguishes a valid `0` balance from `null`, `NaN`, or failed/unavailable states.
 */
export function hasValidBalance(org: OrganizationAccountsPayable): boolean {
  return (
    org.status === 'success' &&
    org.balance !== null &&
    Number.isFinite(org.balance)
  )
}

/**
 * Returns true when an organization's balance is missing or unavailable.
 */
export function isMissingBalance(org: OrganizationAccountsPayable): boolean {
  return !hasValidBalance(org)
}

/**
 * Returns all organizations whose balance could not be retrieved or is unavailable.
 */
export function getMissingBalanceOrganizations(
  organizations: readonly OrganizationAccountsPayable[],
): OrganizationAccountsPayable[] {
  return organizations.filter(isMissingBalance)
}

/**
 * Validates that all organizations share a single reporting currency.
 * Prevents balances in different currencies from being silently summed.
 */
export function validateCurrencyConsistency(
  organizations: readonly OrganizationAccountsPayable[],
): CurrencyConsistencyResult {
  const uniqueCurrencies = new Set<CurrencyCode>()

  for (const org of organizations) {
    const normalized = org.currency.trim().toUpperCase()
    if (normalized.length > 0) {
      uniqueCurrencies.add(normalized)
    }
  }

  const currenciesFound = Array.from(uniqueCurrencies)
  const hasCurrencyMismatch = currenciesFound.length > 1
  const isConsistent = currenciesFound.length <= 1
  const reportingCurrency =
    currenciesFound.length === 1 ? currenciesFound[0] : null

  return {
    isConsistent,
    hasCurrencyMismatch,
    reportingCurrency,
    currenciesFound,
  }
}

/**
 * Computes retrieval status counts across all organizations.
 */
export function getOrganizationStatusCounts(
  organizations: readonly OrganizationAccountsPayable[],
): OrganizationStatusCounts {
  let successfulCount = 0
  let failedCount = 0
  let unavailableCount = 0
  let missingBalanceCount = 0

  for (const org of organizations) {
    if (org.status === 'success' && hasValidBalance(org)) {
      successfulCount += 1
    } else {
      missingBalanceCount += 1
      if (org.status === 'failed') {
        failedCount += 1
      } else if (org.status === 'unavailable') {
        unavailableCount += 1
      }
    }
  }

  return {
    totalOrganizations: organizations.length,
    successfulCount,
    failedCount,
    unavailableCount,
    missingBalanceCount,
  }
}

/**
 * Calculates the consolidated Accounts Payable total across organizations with valid balances.
 * Returns `total: null` if no valid balances exist or if a currency mismatch is detected.
 */
export function calculateConsolidatedTotal(
  organizations: readonly OrganizationAccountsPayable[],
): ConsolidatedTotalResult {
  const currencyCheck = validateCurrencyConsistency(organizations)

  if (currencyCheck.hasCurrencyMismatch) {
    return {
      total: null,
      reportingCurrency: null,
      hasCurrencyMismatch: true,
      currenciesFound: currencyCheck.currenciesFound,
    }
  }

  const decimals = getCurrencyMinorUnitDecimals(currencyCheck.reportingCurrency)
  let totalMinorUnits = 0
  let validCount = 0

  for (const org of organizations) {
    if (hasValidBalance(org) && org.balance !== null) {
      const minorUnits = toMinorUnits(org.balance, decimals)
      if (minorUnits === null || !Number.isSafeInteger(totalMinorUnits + minorUnits)) {
        return {
          total: null,
          reportingCurrency: currencyCheck.reportingCurrency,
          hasCurrencyMismatch: false,
          currenciesFound: currencyCheck.currenciesFound,
          precisionWarning:
            'The consolidated total could not be calculated safely due to an unsupported numeric magnitude or precision.',
        }
      }
      totalMinorUnits += minorUnits
      validCount += 1
    }
  }

  return {
    total: validCount > 0 ? fromMinorUnits(totalMinorUnits, decimals) : null,
    reportingCurrency: currencyCheck.reportingCurrency,
    hasCurrencyMismatch: false,
    currenciesFound: currencyCheck.currenciesFound,
  }
}

/**
 * Builds the complete consolidated summary for an Accounts Payable report.
 */
export function buildConsolidatedSummary(
  organizations: readonly OrganizationAccountsPayable[],
): ConsolidatedAccountsPayableSummary {
  const totalResult = calculateConsolidatedTotal(organizations)
  const counts = getOrganizationStatusCounts(organizations)

  return {
    total: totalResult.total,
    reportingCurrency: totalResult.reportingCurrency,
    hasCurrencyMismatch: totalResult.hasCurrencyMismatch,
    currenciesFound: totalResult.currenciesFound,
    totalOrganizations: counts.totalOrganizations,
    successfulCount: counts.successfulCount,
    failedCount: counts.failedCount,
    unavailableCount: counts.unavailableCount,
    missingBalanceCount: counts.missingBalanceCount,
    isComplete:
      !totalResult.hasCurrencyMismatch &&
      counts.missingBalanceCount === 0 &&
      counts.totalOrganizations > 0,
  }
}
