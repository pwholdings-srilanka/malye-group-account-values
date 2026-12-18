import { useCallback, useMemo, useState } from 'react'
import type { OrganizationAccountsPayable } from '../types'

export interface UseOrganizationFilterResult {
  selectedIds: string[]
  selectedIdSet: ReadonlySet<string>
  filteredOrganizations: OrganizationAccountsPayable[]
  selectedCount: number
  totalCount: number
  isFiltered: boolean
  allSelected: boolean
  noneSelected: boolean
  toggleOrganization: (organizationId: string) => void
  selectAll: () => void
  clearAll: () => void
  resetFilters: () => void
}

/**
 * Filters organizations by case-insensitive partial name match while preserving order.
 */
export function filterOrganizationsBySearch(
  organizations: readonly OrganizationAccountsPayable[],
  searchQuery: string,
): OrganizationAccountsPayable[] {
  const normalized = searchQuery.trim().toLowerCase()
  if (!normalized) {
    return [...organizations]
  }
  return organizations.filter((org) =>
    org.organizationName.toLowerCase().includes(normalized),
  )
}

/**
 * Reconciles a custom selection array against the latest organization list,
 * preserving valid selections when organizations are added or removed.
 */
export function reconcileSelectedOrganizationIds(
  customSelectedIds: readonly string[] | null,
  organizations: readonly OrganizationAccountsPayable[],
): string[] {
  const validIds = new Set(organizations.map((org) => org.organizationId))

  if (customSelectedIds === null) {
    return organizations.map((org) => org.organizationId)
  }

  return customSelectedIds.filter((id) => validIds.has(id))
}

/**
 * Manages multi-select organization filtering by organization ID.
 * Preserves original organization order and reconciles selection across refreshes
 * without triggering additional API requests.
 */
export function useOrganizationFilter(
  organizations: readonly OrganizationAccountsPayable[],
): UseOrganizationFilterResult {
  // `null` represents the default "all organizations selected" state.
  const [customSelectedIds, setCustomSelectedIds] = useState<string[] | null>(
    null,
  )

  const selectedIds = useMemo(
    () => reconcileSelectedOrganizationIds(customSelectedIds, organizations),
    [customSelectedIds, organizations],
  )

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const filteredOrganizations = useMemo(
    () => organizations.filter((org) => selectedIdSet.has(org.organizationId)),
    [organizations, selectedIdSet],
  )

  const toggleOrganization = useCallback(
    (organizationId: string) => {
      setCustomSelectedIds((prev) => {
        const current = reconcileSelectedOrganizationIds(prev, organizations)
        const nextSet = new Set(current)

        if (nextSet.has(organizationId)) {
          nextSet.delete(organizationId)
        } else {
          nextSet.add(organizationId)
        }

        if (
          nextSet.size === organizations.length &&
          organizations.length > 0
        ) {
          return null
        }

        return organizations
          .map((org) => org.organizationId)
          .filter((id) => nextSet.has(id))
      })
    },
    [organizations],
  )

  const selectAll = useCallback(() => {
    setCustomSelectedIds(null)
  }, [])

  const clearAll = useCallback(() => {
    setCustomSelectedIds([])
  }, [])

  const resetFilters = useCallback(() => {
    setCustomSelectedIds(null)
  }, [])

  const selectedCount = filteredOrganizations.length
  const totalCount = organizations.length

  return {
    selectedIds,
    selectedIdSet,
    filteredOrganizations,
    selectedCount,
    totalCount,
    isFiltered: selectedCount !== totalCount,
    allSelected: totalCount > 0 && selectedCount === totalCount,
    noneSelected: selectedCount === 0,
    toggleOrganization,
    selectAll,
    clearAll,
    resetFilters,
  }
}
