import { MOCK_ACCOUNTS_PAYABLE_ORGANIZATIONS } from '../data/mockAccountsPayableData'
import type {
  AccountsPayableService,
  ConsolidatedAccountsPayableReport,
} from '../types'
import { buildConsolidatedSummary } from '../utils/accountsPayableCalculations'

const DEFAULT_MOCK_DELAY_MS = 250

function waitWithAbort(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Request was aborted', 'AbortError'))
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, delayMs)

    function onAbort() {
      clearTimeout(timer)
      reject(new DOMException('Request was aborted', 'AbortError'))
    }

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Mock implementation of `AccountsPayableService` for local development
 * before Zoho Books API credentials and OAuth integration are available.
 */
export class MockAccountsPayableService implements AccountsPayableService {
  private readonly delayMs: number

  constructor(delayMs = DEFAULT_MOCK_DELAY_MS) {
    this.delayMs = delayMs
  }

  async getConsolidatedReport(
    signal?: AbortSignal,
  ): Promise<ConsolidatedAccountsPayableReport> {
    await waitWithAbort(this.delayMs, signal)

    const organizations = MOCK_ACCOUNTS_PAYABLE_ORGANIZATIONS.map((org) => ({
      ...org,
    }))
    const summary = buildConsolidatedSummary(organizations)

    return {
      accountName: 'Accounts Payable',
      reportingCurrency: summary.reportingCurrency,
      organizations,
      summary,
      generatedAt: new Date().toISOString(),
      isComplete: summary.isComplete,
      warnings: [],
    }
  }
}
