import type { RowInput } from 'jspdf-autotable'
import type { ConsolidatedAccountsPayableReport } from '../types'
import {
  buildBalanceColumnLabel,
  buildGrandTotalCellText,
  buildOrganizationBalanceCellText,
  buildReportSummaryPresentation,
  buildReportWarnings,
  buildSortedOrganizationRows,
  formatReportGeneratedAt,
  formatReportLastRetrieved,
} from './reportPresentation'

export interface ExportAccountsPayablePdfOptions {
  report: ConsolidatedAccountsPayableReport
  totalAvailableOrganizations: number
  dataSourceLabel?: string
  isStaleData?: boolean
  staleDataMessage?: string
}

/**
 * Generates `Accounts_Payable_Report_YYYY-MM-DD.pdf` using the report timestamp
 * or current local date.
 */
export function buildPdfFilename(generatedAt?: string): string {
  const date = generatedAt ? new Date(generatedAt) : new Date()
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date
  const year = safeDate.getFullYear()
  const month = String(safeDate.getMonth() + 1).padStart(2, '0')
  const day = String(safeDate.getDate()).padStart(2, '0')

  return `Accounts_Payable_Report_${year}-${month}-${day}.pdf`
}

const NAVY: [number, number, number] = [15, 23, 42]
const SLATE: [number, number, number] = [71, 85, 105]
const MUTED: [number, number, number] = [100, 116, 139]
const BORDER: [number, number, number] = [226, 232, 240]
const STRIPE: [number, number, number] = [248, 250, 252]
const GRAND_TOTAL_FILL: [number, number, number] = [226, 232, 240]
const WARNING_TEXT: [number, number, number] = [146, 64, 14]
const ERROR_TEXT: [number, number, number] = [153, 27, 27]

/**
 * Lazily imports jsPDF and jsPDF-AutoTable and builds an A4 portrait
 * consolidated Accounts Payable PDF document using the approved
 * header / financial summary / vertical organization table / footer
 * layout, with automatic vertical pagination only.
 */
export async function buildAccountsPayablePdfDocument({
  report,
  // Retained in the options contract for API stability; the approved
  // layout shows only the selected organization count (`organizations`
  // field on `summary`), not "selected of total available".
  totalAvailableOrganizations: _totalAvailableOrganizations,
  dataSourceLabel = 'Zoho Books (Live)',
  isStaleData = false,
  staleDataMessage,
}: ExportAccountsPayablePdfOptions) {
  if (report.organizations.length === 0) {
    throw new Error(
      'Cannot export PDF report when no organizations are selected.',
    )
  }

  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  })

  const marginX = 15
  const pageWidth = doc.internal.pageSize.getWidth()
  const contentWidth = pageWidth - marginX * 2
  let cursorY = 18

  // Header
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14.5)
  doc.setTextColor(...NAVY)
  doc.text('Consolidated Accounts Payable Report', marginX, cursorY)
  cursorY += 6

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...SLATE)
  doc.text(
    `${formatReportGeneratedAt()}  |  ${dataSourceLabel}`,
    marginX,
    cursorY,
  )
  cursorY += 4

  doc.setDrawColor(...BORDER)
  doc.setLineWidth(0.3)
  doc.line(marginX, cursorY, marginX + contentWidth, cursorY)
  cursorY += 7

  // Financial Summary
  const summaryPresentation = buildReportSummaryPresentation(report)
  const summaryBoxHeight = 22
  doc.setFillColor(...STRIPE)
  doc.roundedRect(marginX, cursorY, contentWidth, summaryBoxHeight, 2, 2, 'F')

  const summaryLeftX = marginX + 5
  const summaryRightX = marginX + contentWidth / 2 + 5
  let summaryRowY = cursorY + 7

  const drawSummaryItem = (x: number, y: number, label: string, value: string) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...SLATE)
    doc.text(label, x, y)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(...NAVY)
    doc.text(value, x, y + 5)
  }

  drawSummaryItem(
    summaryLeftX,
    summaryRowY,
    summaryPresentation.totalLabel,
    summaryPresentation.totalDisplay,
  )
  drawSummaryItem(
    summaryRightX,
    summaryRowY,
    'Organizations',
    `${summaryPresentation.organizationsSelected}`,
  )
  summaryRowY += 10
  drawSummaryItem(
    summaryLeftX,
    summaryRowY,
    'Retrieved',
    `${summaryPresentation.retrievedCount} of ${summaryPresentation.organizationsSelected}`,
  )
  drawSummaryItem(
    summaryRightX,
    summaryRowY,
    'Report Status',
    summaryPresentation.reportStatus,
  )

  cursorY += summaryBoxHeight + 6

  // Warnings
  const warnings = buildReportWarnings(report, isStaleData, staleDataMessage)
  doc.setFontSize(8.3)
  for (const warning of warnings) {
    const isErrorWarning = warning.startsWith('Currency Mismatch')
    doc.setTextColor(...(isErrorWarning ? ERROR_TEXT : WARNING_TEXT))
    const wrapped = doc.splitTextToSize(warning, contentWidth) as string[]
    doc.text(wrapped, marginX, cursorY)
    cursorY += wrapped.length * 4.1
  }

  cursorY += 2

  // Organization-wise Accounts Payable Table
  const rows = buildSortedOrganizationRows(report)
  const balanceColumnLabel = buildBalanceColumnLabel(report)

  const head: RowInput[] = [['No.', 'Organization', balanceColumnLabel]]
  const body: RowInput[] = rows.map((row) => [
    row.rowNumber,
    row.organizationName,
    buildOrganizationBalanceCellText(row, report),
  ])

  body.push([
    { content: 'Grand Total', colSpan: 2, styles: { halign: 'left', fontStyle: 'bold' } },
    buildGrandTotalCellText(report),
  ])

  const grandTotalRowIndex = body.length - 1

  autoTable(doc, {
    startY: cursorY,
    head,
    body,
    theme: 'grid',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    margin: { left: marginX, right: marginX, top: 20, bottom: 24 },
    styles: {
      font: 'helvetica',
      fontSize: 9.5,
      cellPadding: 2.6,
      overflow: 'linebreak',
      lineColor: BORDER,
      lineWidth: 0.2,
      textColor: NAVY,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: NAVY,
      fontStyle: 'bold',
      valign: 'middle',
    },
    alternateRowStyles: {
      fillColor: STRIPE,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 14 },
      1: { halign: 'left', cellWidth: contentWidth - 14 - 45 },
      2: { halign: 'right', cellWidth: 45 },
    },
    didParseCell(data) {
      if (data.section === 'head' && data.column.index === 2) {
        data.cell.styles.halign = 'right'
      }
      if (data.section === 'body' && data.row.index === grandTotalRowIndex) {
        data.cell.styles.fillColor = GRAND_TOTAL_FILL
        data.cell.styles.textColor = NAVY
        data.cell.styles.fontStyle = 'bold'
        if (data.column.index === 1) {
          data.cell.styles.halign = 'right'
        }
      }
    },
  })

  // Footer (every page)
  const totalPages = doc.getNumberOfPages()
  const pageHeight = doc.internal.pageSize.getHeight()
  const lastRetrieved = formatReportLastRetrieved(report)
  const generatedAt = formatReportGeneratedAt()

  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page)

    const footerY = pageHeight - 14
    doc.setDrawColor(...BORDER)
    doc.setLineWidth(0.2)
    doc.line(marginX, footerY, marginX + contentWidth, footerY)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.6)
    doc.setTextColor(...MUTED)
    doc.text(
      `Last Retrieved: ${lastRetrieved}   |   Report Generated: ${generatedAt}`,
      marginX,
      footerY + 4.5,
    )
    doc.text(
      'Consolidated Finance Report',
      marginX,
      footerY + 9,
    )
    doc.text(
      `Page ${page} of ${totalPages}`,
      marginX + contentWidth,
      footerY + 9,
      { align: 'right' },
    )
  }

  return doc
}

/**
 * Generates and downloads a PDF (.pdf) file for the filtered Accounts Payable report.
 */
export async function exportAccountsPayablePdf(
  options: ExportAccountsPayablePdfOptions,
): Promise<string> {
  const doc = await buildAccountsPayablePdfDocument(options)
  const filename = buildPdfFilename(options.report.generatedAt)
  doc.save(filename)
  return filename
}
