import type { CurrencyCode } from '../types'

const numberFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Formats a numeric financial amount with thousand separators and 2 decimal places.
 */
export function formatAmount(amount: number): string {
  return numberFormatter.format(amount)
}

/**
 * Formats a financial amount with an optional currency prefix (e.g., "LKR 21,743,205.95").
 */
export function formatCurrencyAmount(
  amount: number,
  currency: CurrencyCode | null,
): string {
  const formatted = formatAmount(amount)
  return currency ? `${currency} ${formatted}` : formatted
}

/**
 * Formats an ISO timestamp into a concise, readable UTC/local date-time string.
 */
export function formatTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp
  }

  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}
