import { Check, ChevronDown, Filter, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { filterOrganizationsBySearch } from '../hooks/useOrganizationFilter'
import type { OrganizationAccountsPayable } from '../types'

interface OrganizationFilterProps {
  organizations: readonly OrganizationAccountsPayable[]
  selectedIdSet: ReadonlySet<string>
  selectedCount: number
  totalCount: number
  allSelected: boolean
  noneSelected: boolean
  searchQuery: string
  onSearchChange: (query: string) => void
  onToggleOrganization: (organizationId: string) => void
  onSelectAll: () => void
  onClearAll: () => void
}

/**
 * Multi-select organization filter dropdown with case-insensitive search.
 * Uses organization IDs for selection state and preserves original order.
 */
export function OrganizationFilter({
  organizations,
  selectedIdSet,
  selectedCount,
  totalCount,
  allSelected,
  noneSelected,
  searchQuery,
  onSearchChange,
  onToggleOrganization,
  onSelectAll,
  onClearAll,
}: OrganizationFilterProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const visibleOrganizations = useMemo(
    () => filterOrganizationsBySearch(organizations, searchQuery),
    [organizations, searchQuery],
  )

  useEffect(() => {
    if (!isOpen) {
      return
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 sm:text-sm"
      >
        <Filter className="h-4 w-4 text-slate-500" />
        <span>
          Organizations ({selectedCount} / {totalCount})
        </span>
        <ChevronDown
          className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Filter organizations"
          className="absolute left-0 z-30 mt-2 w-72 rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Select Organizations
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onSelectAll}
                disabled={allSelected}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 disabled:cursor-not-allowed disabled:text-slate-400"
              >
                Select All
              </button>
              <span className="text-slate-300" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                onClick={onClearAll}
                disabled={noneSelected}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-slate-400"
              >
                Clear All
              </button>
            </div>
          </div>

          <div className="border-b border-slate-200 p-2">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search organizations..."
                aria-label="Search organizations"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear organization search"
                  className="absolute right-2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {visibleOrganizations.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No matching organizations
            </div>
          ) : (
            <ul
              role="listbox"
              aria-multiselectable="true"
              className="max-h-64 divide-y divide-slate-100 overflow-y-auto p-1.5"
            >
              {visibleOrganizations.map((org) => {
                const isSelected = selectedIdSet.has(org.organizationId)

                return (
                  <li key={org.organizationId}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => onToggleOrganization(org.organizationId)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            isSelected
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </span>
                        <span className="font-medium text-slate-800">
                          {org.organizationName}
                        </span>
                      </span>
                      <span className="text-xs text-slate-500">
                        {org.currency}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
