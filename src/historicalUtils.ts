import type { HistoricalRecord } from './domain'

export function normalizeHistoricalText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleUpperCase('es')
}

export function normalizeHistoricalHeader(value: string): string {
  return normalizeHistoricalText(value)
    .replace(/\s+\(\d+\)$/, '')
    .replace(/[^A-Z0-9]/g, '')
}

export function isPaperTitleRecord(
  record: Pick<HistoricalRecord, 'columnHeaders' | 'rowValues'>,
): boolean {
  const hasSeriesHeader = record.columnHeaders.some(
    (header) => normalizeHistoricalHeader(header) === 'SERIE',
  )

  return (
    !hasSeriesHeader &&
    record.rowValues.some(
      (value) =>
        typeof value === 'string' &&
        normalizeHistoricalHeader(value) === 'PAPELNOTARIAL',
    )
  )
}
