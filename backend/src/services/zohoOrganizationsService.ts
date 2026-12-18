import { zohoBooksGet, ZohoBooksApiError } from './zohoBooksClient.js'
import type { ZohoTokenManager } from './zohoTokenManager.js'
import type {
  ZohoOrganization,
  ZohoOrganizationApiRecord,
  ZohoOrganizationsApiResponse,
} from '../types/zohoBooks.types.js'

const ORGANIZATIONS_PATH = '/books/v3/organizations'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isValidOrganizationRecord(value: unknown): value is Required<
  Pick<ZohoOrganizationApiRecord, 'organization_id' | 'name' | 'currency_code' | 'is_org_active'>
> {
  if (!isRecord(value)) return false
  return (
    typeof value.organization_id === 'string' &&
    value.organization_id.length > 0 &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    typeof value.currency_code === 'string' &&
    value.currency_code.trim().length > 0 &&
    typeof value.is_org_active === 'boolean'
  )
}

/**
 * Validates the raw payload before any field is trusted — a malformed or
 * unexpected shape fails loudly instead of silently becoming an empty
 * organization list.
 */
export function parseOrganizationsResponse(
  payload: unknown,
): ZohoOrganizationApiRecord[] {
  if (!isRecord(payload) || !Array.isArray(payload.organizations)) {
    throw new ZohoBooksApiError(
      'malformed_response',
      'Unexpected response structure from the Zoho Organizations API.',
    )
  }

  const records: ZohoOrganizationApiRecord[] = []
  for (const record of payload.organizations) {
    if (!isValidOrganizationRecord(record)) {
      throw new ZohoBooksApiError(
        'malformed_response',
        'The Zoho Organizations API returned a record missing required fields (organization_id, name, currency_code, is_org_active).',
      )
    }
    records.push(record)
  }
  return records
}

/** Throws on a duplicate `organization_id` rather than silently dropping it. */
export function assertNoDuplicateOrganizationIds(
  records: readonly ZohoOrganizationApiRecord[],
): void {
  const seen = new Set<string>()
  for (const record of records) {
    const id = record.organization_id as string
    if (seen.has(id)) {
      throw new ZohoBooksApiError(
        'malformed_response',
        'Duplicate organization_id returned by the Zoho Organizations API.',
      )
    }
    seen.add(id)
  }
}

/**
 * Maps validated records to the application shape, keeping only active
 * organizations (`is_org_active === true`) and the currency Zoho itself
 * reports — never defaulted to LKR or any other fixed currency.
 */
export function mapToActiveOrganizations(
  records: readonly ZohoOrganizationApiRecord[],
): ZohoOrganization[] {
  return records
    .filter((record) => record.is_org_active === true)
    .map((record) => ({
      organizationId: record.organization_id as string,
      organizationName: record.name as string,
      currencyCode: (record.currency_code as string).trim().toUpperCase(),
    }))
}

/**
 * Fetches the live, active organization list for the authenticated
 * session. Never hardcodes an organization id, name, or count — the API
 * response is the single source of truth. Throws rather than returning an
 * empty list on any failure, so a failed retrieval is never confused with
 * a genuinely empty organization set.
 *
 * The Zoho Books Organizations endpoint is not documented as paginated
 * (unlike list endpoints such as Chart of Accounts, which expose
 * `page_context`), so no pagination loop is implemented here. If Zoho
 * changes this, `parseOrganizationsResponse` validates `organizations` as
 * an array regardless, but a future, larger-than-one-page account would
 * need this revisited.
 */
export async function getActiveOrganizations(
  tokenManager: ZohoTokenManager,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ZohoOrganization[]> {
  const payload = await zohoBooksGet<ZohoOrganizationsApiResponse>(
    tokenManager,
    sessionId,
    ORGANIZATIONS_PATH,
    { signal },
  )

  const records = parseOrganizationsResponse(payload)
  assertNoDuplicateOrganizationIds(records)
  return mapToActiveOrganizations(records)
}
