import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OrganizationAccountsPayableRecord } from '../types/accountsPayableReport.types.js'
import {
  buildConsolidatedSummary,
  calculateConsolidatedTotal,
  getCurrencyMinorUnitDecimals,
  toMinorUnits,
} from '../utils/financialCalculations.js'

function org(overrides: Partial<OrganizationAccountsPayableRecord>): OrganizationAccountsPayableRecord {
  return {
    organizationId: '1',
    organizationName: 'Org',
    currency: 'LKR',
    accountId: 'acc-1',
    accountName: 'Accounts Payable',
    balance: 100,
    status: 'success',
    lastUpdated: new Date().toISOString(),
    ...overrides,
  }
}

test('all organizations successful: sums to the correct total', () => {
  const orgs = [org({ balance: 100 }), org({ balance: 200 }), org({ balance: 50.5 })]
  const result = calculateConsolidatedTotal(orgs)
  assert.equal(result.total, 350.5)
  assert.equal(result.reportingCurrency, 'LKR')
})

test('partial organization failures: total reflects only successful ones, report marked incomplete', () => {
  const orgs = [
    org({ balance: 100 }),
    org({ organizationId: '2', status: 'failed', balance: null, errorMessage: 'x' }),
  ]
  const { summary } = buildConsolidatedSummary(orgs)
  assert.equal(summary.total, 100)
  assert.equal(summary.isComplete, false)
  assert.equal(summary.failedCount, 1)
  assert.equal(summary.successfulCount, 1)
})

test('all organizations failed: total is null, never a fabricated zero', () => {
  const orgs = [
    org({ status: 'failed', balance: null }),
    org({ organizationId: '2', status: 'unavailable', balance: null }),
  ]
  const { summary } = buildConsolidatedSummary(orgs)
  assert.equal(summary.total, null)
  assert.equal(summary.successfulCount, 0)
  assert.equal(summary.isComplete, false)
})

test('missing balances are never treated as zero in the total', () => {
  const orgs = [org({ balance: 100 }), org({ organizationId: '2', status: 'unavailable', balance: null })]
  const result = calculateConsolidatedTotal(orgs)
  assert.equal(result.total, 100, 'the missing org must not contribute a 0')
})

test('a successful zero balance is included and distinguishable from missing', () => {
  const orgs = [org({ balance: 0 })]
  const { summary } = buildConsolidatedSummary(orgs)
  assert.equal(summary.total, 0)
  assert.equal(summary.successfulCount, 1)
  assert.equal(summary.missingBalanceCount, 0)
  assert.equal(summary.isComplete, true)
})

test('mixed currencies: total is null, mismatch flagged, individual balances preserved', () => {
  const orgs = [org({ currency: 'LKR', balance: 100 }), org({ organizationId: '2', currency: 'USD', balance: 50 })]
  const result = calculateConsolidatedTotal(orgs)
  assert.equal(result.total, null)
  assert.equal(result.hasCurrencyMismatch, true)
  assert.deepEqual(result.currenciesFound, ['LKR', 'USD'])
  assert.equal(orgs[0].balance, 100)
  assert.equal(orgs[1].balance, 50)
})

test('currency decimal places: JPY uses 0 decimals, BHD uses 3, LKR uses 2', () => {
  assert.equal(getCurrencyMinorUnitDecimals('JPY'), 0)
  assert.equal(getCurrencyMinorUnitDecimals('BHD'), 3)
  assert.equal(getCurrencyMinorUnitDecimals('LKR'), 2)
  assert.equal(getCurrencyMinorUnitDecimals('usd'), 2)
})

test('decimal precision and rounding: avoids floating-point drift across many additions', () => {
  const orgs = Array.from({ length: 10 }, (_, i) => org({ organizationId: String(i), balance: 0.1 }))
  const result = calculateConsolidatedTotal(orgs)
  assert.equal(result.total, 1)
})

test('negative payable balances (debit) are summed correctly alongside positive ones', () => {
  const orgs = [org({ balance: 100 }), org({ organizationId: '2', balance: -40 })]
  const result = calculateConsolidatedTotal(orgs)
  assert.equal(result.total, 60)
})

test('an empty organization list produces a null total, not a fabricated zero', () => {
  const { summary } = buildConsolidatedSummary([])
  assert.equal(summary.total, null)
  assert.equal(summary.totalOrganizations, 0)
  assert.equal(summary.isComplete, false)
})

test('toMinorUnits returns null (safe-integer overflow) rather than a wrong number for an extreme value', () => {
  assert.equal(toMinorUnits(Number.MAX_SAFE_INTEGER, 2), null)
})

test('toMinorUnits returns null for a non-finite amount', () => {
  assert.equal(toMinorUnits(Number.NaN, 2), null)
  assert.equal(toMinorUnits(Number.POSITIVE_INFINITY, 2), null)
})

test('an unsafe total magnitude withholds the consolidated total with an explicit warning, not a wrong figure', () => {
  const orgs = [org({ balance: Number.MAX_SAFE_INTEGER / 50 }), org({ organizationId: '2', balance: Number.MAX_SAFE_INTEGER / 50 })]
  const { summary, warnings } = buildConsolidatedSummary(orgs)
  if (summary.total === null) {
    assert.ok(warnings.length > 0)
  } else {
    // Only acceptable if the sum genuinely stayed within safe bounds.
    assert.ok(Number.isSafeInteger(Math.round(summary.total * 100)))
  }
})
