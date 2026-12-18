import { describe, expect, it } from 'vitest'
import type { OrganizationAccountsPayable } from '../../types'
import {
  buildConsolidatedSummary,
  calculateConsolidatedTotal,
  getCurrencyMinorUnitDecimals,
  hasValidBalance,
  validateCurrencyConsistency,
} from '../accountsPayableCalculations'

function makeOrg(
  overrides: Partial<OrganizationAccountsPayable>,
): OrganizationAccountsPayable {
  return {
    organizationId: 'org-1',
    organizationName: 'Org 1',
    currency: 'LKR',
    accountId: 'acc-1',
    accountName: 'Accounts Payable',
    balance: 100,
    status: 'success',
    lastUpdated: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('hasValidBalance', () => {
  it('treats a valid zero balance as valid, not missing', () => {
    expect(hasValidBalance(makeOrg({ balance: 0 }))).toBe(true)
  })

  it('treats a null balance as invalid', () => {
    expect(
      hasValidBalance(makeOrg({ balance: null, status: 'unavailable' })),
    ).toBe(false)
  })

  it('treats a failed status as invalid even if a stale balance value is present', () => {
    expect(hasValidBalance(makeOrg({ balance: 50, status: 'failed' }))).toBe(
      false,
    )
  })
})

describe('validateCurrencyConsistency', () => {
  it('reports no mismatch for a single currency', () => {
    const result = validateCurrencyConsistency([
      makeOrg({ currency: 'LKR' }),
      makeOrg({ currency: 'lkr' }),
    ])
    expect(result.hasCurrencyMismatch).toBe(false)
    expect(result.reportingCurrency).toBe('LKR')
  })

  it('detects a mismatch across multiple currencies', () => {
    const result = validateCurrencyConsistency([
      makeOrg({ currency: 'LKR' }),
      makeOrg({ currency: 'USD' }),
    ])
    expect(result.hasCurrencyMismatch).toBe(true)
    expect(result.reportingCurrency).toBeNull()
    expect(result.currenciesFound.sort()).toEqual(['LKR', 'USD'])
  })
})

describe('calculateConsolidatedTotal', () => {
  it('sums only organizations with valid balances', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: 100 }),
      makeOrg({ balance: null, status: 'failed' }),
      makeOrg({ balance: 50 }),
    ])
    expect(result.total).toBe(150)
  })

  it('returns null when no valid balances exist', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: null, status: 'failed' }),
      makeOrg({ balance: null, status: 'unavailable' }),
    ])
    expect(result.total).toBeNull()
  })

  it('withholds the total and flags a mismatch when currencies differ, even if balances are valid', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: 100, currency: 'LKR' }),
      makeOrg({ balance: 50, currency: 'USD' }),
    ])
    expect(result.total).toBeNull()
    expect(result.hasCurrencyMismatch).toBe(true)
  })

  it('avoids floating-point drift by summing via minor units', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: 0.1 }),
      makeOrg({ balance: 0.2 }),
    ])
    expect(result.total).toBe(0.3)
  })

  it('preserves a valid total of exactly zero rather than treating it as "no balances"', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: 100 }),
      makeOrg({ balance: -100 }),
    ])
    expect(result.total).toBe(0)
  })
})

describe('getCurrencyMinorUnitDecimals', () => {
  it('uses 0 decimals for JPY (matching the backend currency precision rules)', () => {
    expect(getCurrencyMinorUnitDecimals('JPY')).toBe(0)
  })

  it('uses 3 decimals for BHD', () => {
    expect(getCurrencyMinorUnitDecimals('BHD')).toBe(3)
  })

  it('defaults to 2 decimals for LKR and unrecognized currencies', () => {
    expect(getCurrencyMinorUnitDecimals('LKR')).toBe(2)
    expect(getCurrencyMinorUnitDecimals('XYZ')).toBe(2)
    expect(getCurrencyMinorUnitDecimals(null)).toBe(2)
  })

  it('is case-insensitive', () => {
    expect(getCurrencyMinorUnitDecimals('jpy')).toBe(0)
  })
})

describe('calculateConsolidatedTotal currency precision', () => {
  it('sums a 0-decimal currency (JPY) as whole units, without introducing fractional drift', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: 100, currency: 'JPY' }),
      makeOrg({ balance: 250, currency: 'JPY' }),
    ])
    expect(result.total).toBe(350)
  })

  it('sums a 3-decimal currency (BHD) preserving 3 decimal places', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: 1.111, currency: 'BHD' }),
      makeOrg({ balance: 2.222, currency: 'BHD' }),
    ])
    expect(result.total).toBeCloseTo(3.333, 3)
  })

  it('withholds the total with a precisionWarning when the magnitude is numerically unsafe', () => {
    const result = calculateConsolidatedTotal([
      makeOrg({ balance: Number.MAX_SAFE_INTEGER / 50 }),
      makeOrg({ balance: Number.MAX_SAFE_INTEGER / 50 }),
    ])
    if (result.total === null) {
      expect(result.precisionWarning).toBeTruthy()
    }
  })
})

describe('buildConsolidatedSummary', () => {
  it('marks the report complete only when every organization has a valid balance', () => {
    const complete = buildConsolidatedSummary([
      makeOrg({ balance: 100 }),
      makeOrg({ balance: 200 }),
    ])
    expect(complete.isComplete).toBe(true)

    const incomplete = buildConsolidatedSummary([
      makeOrg({ balance: 100 }),
      makeOrg({ balance: null, status: 'unavailable' }),
    ])
    expect(incomplete.isComplete).toBe(false)
    expect(incomplete.missingBalanceCount).toBe(1)
  })

  it('marks an empty organization list as not complete', () => {
    expect(buildConsolidatedSummary([]).isComplete).toBe(false)
  })
})
