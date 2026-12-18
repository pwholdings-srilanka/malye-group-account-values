import type {
  ConsolidatedAccountsPayableSummary,
  OrganizationAccountsPayableRecord,
} from '../types/accountsPayableReport.types.js'

/**
 * ISO 4217 currencies that do not use 2 decimal places as their minor
 * unit. Everything not listed here defaults to 2 decimals, which is the
 * ISO 4217 convention for the overwhelming majority of currencies — this
 * is a documented default, not an unvalidated guess.
 */
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW',
  'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
])
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'])

export function getCurrencyMinorUnitDecimals(currency: string): number {
  const normalized = currency.trim().toUpperCase()
  if (ZERO_DECIMAL_CURRENCIES.has(normalized)) return 0
  if (THREE_DECIMAL_CURRENCIES.has(normalized)) return 3
  return 2
}

/**
 * Converts a currency amount to integer minor units to avoid IEEE-754
 * floating-point summation drift. Returns `null` (rather than silently
 * wrapping or producing a wrong value) if the amount is non-finite or the
 * conversion would exceed `Number.MAX_SAFE_INTEGER` — this is the
 * "unsupported precision/magnitude" explicit-failure path.
 */
export function toMinorUnits(amount: number, decimals: number): number | null {
  if (!Number.isFinite(amount)) return null
  const factor = 10 ** decimals
  const minorUnits = Math.sign(amount) * Math.round((Math.abs(amount) + Number.EPSILON) * factor)
  if (!Number.isSafeInteger(minorUnits)) return null
  return minorUnits
}

export function fromMinorUnits(minorUnits: number, decimals: number): number {
  return minorUnits / 10 ** decimals
}

export function hasValidBalance(org: OrganizationAccountsPayableRecord): boolean {
  return org.status === 'success' && org.balance !== null && Number.isFinite(org.balance)
}

export function isMissingBalance(org: OrganizationAccountsPayableRecord): boolean {
  return !hasValidBalance(org)
}

export interface CurrencyConsistencyResult {
  hasCurrencyMismatch: boolean
  reportingCurrency: string | null
  currenciesFound: string[]
}

export function validateCurrencyConsistency(
  organizations: readonly OrganizationAccountsPayableRecord[],
): CurrencyConsistencyResult {
  const unique = new Set<string>()
  for (const org of organizations) {
    const normalized = org.currency.trim().toUpperCase()
    if (normalized.length > 0) unique.add(normalized)
  }
  const currenciesFound = Array.from(unique).sort()
  return {
    hasCurrencyMismatch: currenciesFound.length > 1,
    reportingCurrency: currenciesFound.length === 1 ? currenciesFound[0] : null,
    currenciesFound,
  }
}

export interface OrganizationStatusCounts {
  totalOrganizations: number
  successfulCount: number
  failedCount: number
  unavailableCount: number
  missingBalanceCount: number
}

export function getOrganizationStatusCounts(
  organizations: readonly OrganizationAccountsPayableRecord[],
): OrganizationStatusCounts {
  let successfulCount = 0
  let failedCount = 0
  let unavailableCount = 0
  let missingBalanceCount = 0

  for (const org of organizations) {
    if (hasValidBalance(org)) {
      successfulCount += 1
    } else {
      missingBalanceCount += 1
      if (org.status === 'failed') failedCount += 1
      else if (org.status === 'unavailable') unavailableCount += 1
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

export interface ConsolidatedTotalResult {
  total: number | null
  reportingCurrency: string | null
  hasCurrencyMismatch: boolean
  currenciesFound: string[]
  /** Set when a total could not be safely computed for a reason other
   * than "no valid balances" or "currency mismatch" (e.g. magnitude
   * overflow) — callers should surface this as a report warning. */
  precisionWarning: string | null
}

/**
 * Sums valid organization balances into a single consolidated total.
 * Returns `total: null` (never a silently wrong number) when: there are
 * no valid balances, the organizations use more than one currency, or the
 * sum would overflow safe-integer minor-unit arithmetic for the detected
 * currency's precision.
 */
export function calculateConsolidatedTotal(
  organizations: readonly OrganizationAccountsPayableRecord[],
): ConsolidatedTotalResult {
  const currencyCheck = validateCurrencyConsistency(organizations)

  if (currencyCheck.hasCurrencyMismatch) {
    return {
      total: null,
      reportingCurrency: null,
      hasCurrencyMismatch: true,
      currenciesFound: currencyCheck.currenciesFound,
      precisionWarning: null,
    }
  }

  if (!currencyCheck.reportingCurrency) {
    return {
      total: null,
      reportingCurrency: null,
      hasCurrencyMismatch: false,
      currenciesFound: currencyCheck.currenciesFound,
      precisionWarning: null,
    }
  }

  const decimals = getCurrencyMinorUnitDecimals(currencyCheck.reportingCurrency)
  let totalMinorUnits = 0
  let validCount = 0

  for (const org of organizations) {
    if (!hasValidBalance(org) || org.balance === null) continue
    const minorUnits = toMinorUnits(org.balance, decimals)
    if (minorUnits === null) {
      return {
        total: null,
        reportingCurrency: currencyCheck.reportingCurrency,
        hasCurrencyMismatch: false,
        currenciesFound: currencyCheck.currenciesFound,
        precisionWarning: `A balance for currency ${currencyCheck.reportingCurrency} could not be safely represented in minor units; the consolidated total was withheld rather than risk an incorrect figure.`,
      }
    }
    if (!Number.isSafeInteger(totalMinorUnits + minorUnits)) {
      return {
        total: null,
        reportingCurrency: currencyCheck.reportingCurrency,
        hasCurrencyMismatch: false,
        currenciesFound: currencyCheck.currenciesFound,
        precisionWarning:
          'The consolidated total would exceed safe integer precision; it was withheld rather than risk an incorrect figure.',
      }
    }
    totalMinorUnits += minorUnits
    validCount += 1
  }

  return {
    total: validCount > 0 ? fromMinorUnits(totalMinorUnits, decimals) : null,
    reportingCurrency: currencyCheck.reportingCurrency,
    hasCurrencyMismatch: false,
    currenciesFound: currencyCheck.currenciesFound,
    precisionWarning: null,
  }
}

export function buildConsolidatedSummary(
  organizations: readonly OrganizationAccountsPayableRecord[],
): { summary: ConsolidatedAccountsPayableSummary; warnings: string[] } {
  const totalResult = calculateConsolidatedTotal(organizations)
  const counts = getOrganizationStatusCounts(organizations)
  const warnings: string[] = []
  if (totalResult.precisionWarning) warnings.push(totalResult.precisionWarning)

  return {
    summary: {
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
    },
    warnings,
  }
}
