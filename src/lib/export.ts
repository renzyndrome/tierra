// Export utilities for Excel and PDF.
//
// xlsx / jspdf / jspdf-autotable are browser-only (they trigger file downloads) and
// heavy, so they are imported DYNAMICALLY inside the functions. This keeps them out of
// the SSR module graph — avoiding ERR_MODULE_NOT_FOUND when Nitro externalizes them for
// the server build — and code-splits them out of the initial client bundle (they load
// only when the user actually exports).

const datestamp = () => new Date().toISOString().split('T')[0]

export async function downloadExcel(filename: string, headers: string[], rows: string[][], sheetName = 'Data') {
  const XLSX = await import('xlsx')

  const data = [headers, ...rows]
  const ws = XLSX.utils.aoa_to_sheet(data)

  // Auto-size columns
  const colWidths = headers.map((h, i) => {
    const maxLen = Math.max(h.length, ...rows.map(r => (r[i] ?? '').length))
    return { wch: Math.min(maxLen + 2, 40) }
  })
  ws['!cols'] = colWidths

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheetName)
  XLSX.writeFile(wb, `${filename}-${datestamp()}.xlsx`)
}

export interface WorkbookLayout {
  titleRows?: number[]
  sectionRows?: number[]
  headerRows?: number[]
  freezeRows?: number
  freezeColumns?: number
  filterRow?: number
  centerFromColumn?: number
  merges?: { row: number; from: number; to: number }[]
  totalRow?: boolean
}

export interface WorkbookSheet {
  name: string
  rows: (string | number)[][]
  // Row and column numbers start at 0. Default: row 0 is a frozen header with filters.
  layout?: WorkbookLayout
}

const DEFAULT_LAYOUT: WorkbookLayout = { headerRows: [0], freezeRows: 1, filterRow: 0 }
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const BRAND = 'FF8B1538'
const MARK_FILL = 'FFDCFCE7'
const MAX_COLUMN_WIDTH = 40

// One styled Excel file with several sheets: colored header rows, frozen
// headers, filters, real date cells. Sheet names are cut to Excel's 31 characters.
export async function downloadWorkbook(filename: string, sheets: readonly WorkbookSheet[]) {
  const module = await import('exceljs')
  const ExcelJS = module.default ?? module
  const wb = new ExcelJS.Workbook()

  for (const sheet of sheets) {
    const layout = sheet.layout ?? DEFAULT_LAYOUT
    const columns = Math.max(0, ...sheet.rows.map((r) => r.length))
    const ws = wb.addWorksheet(sheet.name.slice(0, 31), {
      views: [{ state: 'frozen', xSplit: layout.freezeColumns ?? 0, ySplit: layout.freezeRows ?? 0 }],
    })
    ws.addRows(
      sheet.rows.map((row) =>
        row.map((cell) => (typeof cell === 'string' && ISO_DATE.test(cell) ? new Date(`${cell}T00:00:00Z`) : cell)),
      ),
    )

    const dataStart = Math.max(-1, ...(layout.headerRows ?? [])) + 1
    for (let c = 0; c < columns; c++) {
      const cells = sheet.rows.slice(dataStart).map((r) => r[c] ?? '')
      const headers = (layout.headerRows ?? []).map((r) => sheet.rows[r]?.[c] ?? '')
      const isDate = cells.some((cell) => typeof cell === 'string' && ISO_DATE.test(cell))
      const widest = Math.max(0, ...[...cells, ...headers].map((cell) => String(cell).length))
      const column = ws.getColumn(c + 1)
      column.width = isDate ? 14 : Math.min(Math.max(widest + 2, 5), MAX_COLUMN_WIDTH)
      if (isDate) column.numFmt = 'mmm d, yyyy'
      if (layout.centerFromColumn !== undefined && c >= layout.centerFromColumn) {
        column.alignment = { horizontal: 'center' }
      }
    }

    for (const r of layout.titleRows ?? []) ws.getRow(r + 1).font = { bold: true, size: 16, color: { argb: BRAND } }
    for (const r of layout.sectionRows ?? []) ws.getRow(r + 1).font = { bold: true, size: 12 }
    for (const r of layout.headerRows ?? []) {
      for (let c = 1; c <= Math.max(columns, sheet.rows[r]?.length ?? 0); c++) {
        const cell = ws.getRow(r + 1).getCell(c)
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } }
      }
    }
    for (const merge of layout.merges ?? []) ws.mergeCells(merge.row + 1, merge.from + 1, merge.row + 1, merge.to + 1)
    if (layout.totalRow && sheet.rows.length > 0) ws.getRow(sheet.rows.length).font = { bold: true }
    if (layout.filterRow !== undefined && columns > 0) {
      ws.autoFilter = { from: { row: layout.filterRow + 1, column: 1 }, to: { row: layout.filterRow + 1, column: columns } }
    }
    // A light green cell for each attendance mark.
    sheet.rows.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (cell === '✓') {
          ws.getRow(r + 1).getCell(c + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MARK_FILL } }
        }
      }),
    )
  }

  const buffer = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = `${filename}-${datestamp()}.xlsx`
  link.click()
  URL.revokeObjectURL(url)
}

export async function downloadPDF(filename: string, headers: string[], rows: string[][], title?: string) {
  const { default: jsPDF } = await import('jspdf')
  const { default: autoTable } = await import('jspdf-autotable')

  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait' })

  if (title) {
    doc.setFontSize(16)
    doc.text(title, 14, 20)
  }

  autoTable(doc, {
    head: [headers],
    body: rows,
    startY: title ? 28 : 14,
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [139, 21, 56] },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    margin: { left: 10, right: 10 },
  })

  doc.save(`${filename}-${datestamp()}.pdf`)
}
