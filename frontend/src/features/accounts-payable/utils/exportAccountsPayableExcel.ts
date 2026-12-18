import type { ConsolidatedAccountsPayableReport } from '../types'
import { hasValidBalance } from './accountsPayableCalculations'
import { formatTimestamp } from './formatters'

export interface ExportAccountsPayableExcelOptions {
  report: ConsolidatedAccountsPayableReport
  totalAvailableOrganizations: number
  dataSourceLabel?: string
  isStaleData?: boolean
  staleDataMessage?: string
}

const CURRENCY_NUMBER_FORMAT = '#,##0.00'

/**
 * Generates `Accounts_Payable_Report_YYYY-MM-DD.xlsx` using the report timestamp
 * or current local date.
 */
export function buildExcelFilename(generatedAt?: string): string {
  const date = generatedAt ? new Date(generatedAt) : new Date()
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date
  const year = safeDate.getFullYear()
  const month = String(safeDate.getMonth() + 1).padStart(2, '0')
  const day = String(safeDate.getDate()).padStart(2, '0')

  return `Accounts_Payable_Report_${year}-${month}-${day}.xlsx`
}

/**
 * Lazily imports ExcelJS and builds a formatted workbook for the filtered
 * Accounts Payable report.
 */
export async function buildAccountsPayableWorkbook({
  report,
  totalAvailableOrganizations,
  dataSourceLabel = 'Zoho Books (Live)',
  isStaleData = false,
  staleDataMessage,
}: ExportAccountsPayableExcelOptions) {
  if (report.organizations.length === 0) {
    throw new Error(
      'Cannot export Excel report when no organizations are selected.',
    )
  }

  const excelModule = await import('exceljs')
  const ExcelJS = excelModule.default ?? excelModule
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Consolidated Finance Report'
  workbook.created = new Date()

  const worksheet = workbook.addWorksheet('Accounts Payable')
  const { summary, organizations } = report

  const isPartialTotal =
    !summary.hasCurrencyMismatch &&
    summary.missingBalanceCount > 0 &&
    summary.total !== null

  const totalHeaderLabel = isPartialTotal
    ? summary.reportingCurrency
      ? `Partial Total (${summary.reportingCurrency})`
      : 'Partial Total'
    : summary.reportingCurrency
      ? `Total (${summary.reportingCurrency})`
      : 'Total'

  const currencyInfo = summary.hasCurrencyMismatch
    ? `Mixed (${summary.currenciesFound.join(', ')})`
    : (summary.reportingCurrency ?? 'N/A')

  // Row 1: Report Title
  const titleRow = worksheet.addRow(['Consolidated Accounts Payable Report'])
  titleRow.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } }
  titleRow.height = 24

  // Metadata rows
  worksheet.addRow(['Generated At', formatTimestamp(report.generatedAt)])
  worksheet.addRow(['Data Source', dataSourceLabel])
  worksheet.addRow(['Currency', currencyInfo])
  worksheet.addRow([
    'Selected Organizations',
    `${organizations.length} of ${totalAvailableOrganizations}`,
  ])
  // Warning rows when applicable
  if (report.warnings.length > 0) {
    const reportWarningsRow = worksheet.addRow([
      'Report Warnings',
      report.warnings.join(' '),
    ])
    reportWarningsRow.font = { bold: true, color: { argb: 'FF92400E' } }
  }

  if (isStaleData) {
    const staleRow = worksheet.addRow([
      'Stale Data Warning',
      staleDataMessage
        ? `${staleDataMessage} Exported from last successful report.`
        : 'Refresh failed. Exported data reflects the last successfully retrieved report.',
    ])
    staleRow.font = { bold: true, color: { argb: 'FF92400E' } }
  }

  if (summary.hasCurrencyMismatch) {
    const mismatchRow = worksheet.addRow([
      'Currency Warning',
      `Multiple currencies detected (${summary.currenciesFound.join(', ')}). Total withheld to prevent invalid summation.`,
    ])
    mismatchRow.font = { bold: true, color: { argb: 'FF991B1B' } }
  }

  if (summary.missingBalanceCount > 0) {
    const incompleteRow = worksheet.addRow([
      'Completeness Warning',
      `${summary.missingBalanceCount} organization(s) missing a valid balance (${summary.successfulCount} of ${summary.totalOrganizations} retrieved). Unavailable balances are shown as N/A.`,
    ])
    incompleteRow.font = { bold: true, color: { argb: 'FF92400E' } }
  }

  // Blank spacer row before table
  worksheet.addRow([])

  // Table header row: Account | Total | Company 1 | Company 2 | ...
  const headerValues = [
    'Account',
    totalHeaderLabel,
    ...organizations.map((org) => `${org.organizationName} (${org.currency})`),
  ]
  const headerRow = worksheet.addRow(headerValues)
  const headerRowNumber = headerRow.number
  headerRow.height = 24

  headerRow.eachCell((cell, colNumber) => {
    const isTotalCol = colNumber === 2
    cell.font = {
      bold: true,
      size: 11,
      color: { argb: isTotalCol ? 'FF1E3A8A' : 'FF0F172A' },
    }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isTotalCol ? 'FFDBEAFE' : 'FFF1F5F9' },
    }
    cell.alignment = {
      vertical: 'middle',
      horizontal: colNumber === 1 ? 'left' : 'right',
    }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    }
  })

  // Table data row: Accounts Payable | <Total> | <Org 1> | <Org 2> | ...
  const totalCellValue =
    !summary.hasCurrencyMismatch && summary.total !== null
      ? summary.total
      : 'N/A'

  const orgCellValues = organizations.map((org) =>
    hasValidBalance(org) && org.balance !== null ? org.balance : 'N/A',
  )

  const dataRow = worksheet.addRow([
    report.accountName,
    totalCellValue,
    ...orgCellValues,
  ])
  dataRow.height = 22

  dataRow.eachCell((cell, colNumber) => {
    const isAccountCol = colNumber === 1
    const isTotalCol = colNumber === 2
    const isNumeric = typeof cell.value === 'number'

    cell.font = {
      bold: isAccountCol || isTotalCol,
      size: 11,
      color: {
        argb: isTotalCol
          ? isNumeric
            ? 'FF1E3A8A'
            : 'FFB45309'
          : isNumeric || isAccountCol
            ? 'FF0F172A'
            : 'FFB45309',
      },
    }

    if (isTotalCol) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFEFF6FF' },
      }
    }

    cell.alignment = {
      vertical: 'middle',
      horizontal: isAccountCol ? 'left' : 'right',
    }

    if (isNumeric) {
      cell.numFmt = CURRENCY_NUMBER_FORMAT
    }

    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    }
  })

  // Column widths
  worksheet.getColumn(1).width = 24
  worksheet.getColumn(2).width = 22
  for (let i = 0; i < organizations.length; i += 1) {
    const headerLength = `${organizations[i].organizationName} (${organizations[i].currency})`.length
    worksheet.getColumn(i + 3).width = Math.max(18, headerLength + 4)
  }

  // Freeze Account & Total columns (xSplit: 2) and table header row (ySplit: headerRowNumber)
  worksheet.views = [
    {
      state: 'frozen',
      xSplit: 2,
      ySplit: headerRowNumber,
    },
  ]

  return workbook
}

/**
 * Generates and downloads an Excel (.xlsx) file for the filtered Accounts Payable report.
 * Releases temporary browser object URLs after triggering download.
 */
export async function exportAccountsPayableExcel(
  options: ExportAccountsPayableExcelOptions,
): Promise<string> {
  const workbook = await buildAccountsPayableWorkbook(options)
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })

  const filename = buildExcelFilename(options.report.generatedAt)
  const objectUrl = URL.createObjectURL(blob)

  try {
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = filename
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  } finally {
    setTimeout(() => {
      URL.revokeObjectURL(objectUrl)
    }, 1000)
  }

  return filename
}
