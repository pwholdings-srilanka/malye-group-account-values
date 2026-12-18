import { backendAccountsPayableService } from './accountsPayableBackendApi'
import type { AccountsPayableService } from '../types'

// `MockAccountsPayableService` is retained only for isolated automated
// test fixtures (see Phase 8.1). It is not wired into the runtime
// dashboard, which uses the backend-integrated service below (Phase 9.5)
// — the browser never talks to Zoho directly. The legacy Client-based
// (direct browser-to-Zoho, implicit-flow) OAuth implementation that used
// to live alongside it — `zohoAuth.ts`, `zohoOAuthConfig.ts`,
// `zohoAccountsPayableService.ts`, `zohoBalanceAdapters.ts`,
// `zohoOrganizationsApi.ts`, and the `useZohoAuth` hook — was removed in
// Phase 9.3.1 after confirming none of it was still reachable from the
// active render tree; it remains available in git history if ever needed.
export { MockAccountsPayableService } from './mockAccountsPayableService'
export {
  AccountsPayableApiError,
  BackendAccountsPayableService,
  backendAccountsPayableService,
  fetchAccountsPayableReport,
  mapBackendReport,
  type AccountsPayableApiErrorKind,
} from './accountsPayableBackendApi'

/**
 * Active Accounts Payable service instance used by the dashboard. Always
 * the backend-integrated service (Phase 9.5); mock data is never used as a
 * runtime fallback, and the browser never talks to Zoho Books directly.
 */
export const accountsPayableService: AccountsPayableService =
  backendAccountsPayableService
