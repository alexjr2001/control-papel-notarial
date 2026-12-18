import readXlsxFile from 'read-excel-file/browser'
import type {
  HistoricalCell,
  HistoricalSection,
  NewHistoricalRecord,
} from './domain'
import { normalizeHistoricalText } from './historicalUtils'

function columnName(index: number): string {
  let column = index + 1
  let label = ''
  while (column > 0) {
    const remainder = (column - 1) % 26
    label = String.fromCharCode(65 + remainder) + label
    column = Math.floor((column - 1) / 26)
  }
  return label
}

function isHeaderRow(section: HistoricalSection, row: (string | number | boolean | Date | null)[]): boolean {
  const headers = row.map(normalizeHistoricalText)
  if (section === 'documents') {
    return headers.includes('ACTO') && headers.includes('ADQUIRIENTE')
  }
  return headers.includes('SERIE') && headers.includes('DESDE') && headers.includes('HASTA')
}

function isPaperSectionTitle(row: (string | number | boolean | Date | null)[]): boolean {
  const values = row.map(normalizeHistoricalText)
  return values.includes('PAPEL NOTARIAL') && !values.includes('SERIE')
}

function makeColumnHeaders(
  row: (string | number | boolean | Date | null)[],
): string[] {
  const seen = new Map<string, number>()
  return row.map((value, index) => {
    const label = typeof value === 'string' && value.trim()
      ? value.trim()
      : `Columna ${columnName(index)}`
    const count = (seen.get(label) ?? 0) + 1
    seen.set(label, count)
    return count === 1 ? label : `${label} (${count})`
  })
}

function toHistoricalCell(value: string | number | boolean | Date | null): HistoricalCell {
  return value instanceof Date ? value.toISOString() : value
}

export async function parseHistoricalWorkbook(
  file: File,
  section: HistoricalSection,
): Promise<NewHistoricalRecord[]> {
  const sheets = await readXlsxFile(file)
  const records: NewHistoricalRecord[] = []

  for (const { sheet, data: rows } of sheets) {
    let columnHeaders: string[] = []

    rows.forEach((row, rowIndex) => {
      if (isHeaderRow(section, row)) {
        columnHeaders = makeColumnHeaders(row)
        return
      }
      if (section === 'paper' && isPaperSectionTitle(row)) return

      let lastValueIndex = -1
      for (let index = row.length - 1; index >= 0; index -= 1) {
        if (row[index] !== null && row[index] !== undefined) {
          lastValueIndex = index
          break
        }
      }
      if (lastValueIndex < 0) return

      const columnCount = Math.max(columnHeaders.length, lastValueIndex + 1)
      const headers = columnHeaders.length
        ? [
            ...columnHeaders,
            ...Array.from(
              { length: Math.max(0, columnCount - columnHeaders.length) },
              (_, index) => `Columna ${columnName(columnHeaders.length + index)}`,
            ),
          ]
        : Array.from({ length: columnCount }, (_, index) => `Columna ${columnName(index)}`)

      records.push({
        section,
        sourceFile: file.name,
        sourceSheet: sheet,
        sourceRow: rowIndex + 1,
        columnHeaders: headers,
        rowValues: Array.from({ length: columnCount }, (_, index) =>
          toHistoricalCell(row[index] ?? null),
        ),
      })
    })
  }

  return records
}
