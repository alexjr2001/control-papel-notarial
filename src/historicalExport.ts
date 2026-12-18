import writeExcelFile from 'write-excel-file/browser'
import {
  batchCapacity,
  formatPrivateNumber,
  type HistoricalCell,
  type HistoricalRecord,
  type HistoricalSection,
  type NotarialDocument,
  type PaperBatch,
} from './domain'
import {
  isPaperTitleRecord,
  normalizeHistoricalHeader,
} from './historicalUtils'

const documentSystemColumns = [
  'ORIGEN DEL REGISTRO',
  'N.º EP / DOCUMENTO',
  'TIPO DE DOCUMENTO',
  'ACTO',
  'N.º DE MINUTA',
  'CÓDIGO DE ACTO',
  'ADQUIRIENTE',
  'ABOGADO RESPONSABLE',
  'N.º DE SOLICITUD',
  'ESTADO',
  'N.º DE CELULAR',
  'TICKET DE PAGO (IRPE)',
  'FECHA DE REGISTRO',
  'FOJAS ASIGNADAS',
  'OBSERVACIONES',
]

const paperSystemColumns = [
  'ORIGEN DEL REGISTRO',
  'TIPO DE DOCUMENTO',
  'CAPACIDAD (CARAS)',
  'CARAS ASIGNADAS',
  'CARAS DISPONIBLES',
  'FECHA DE REGISTRO EN SISTEMA',
]

function sourceHeaders(records: HistoricalRecord[]): string[] {
  return [...new Set(records.flatMap((record) => record.columnHeaders))]
}

function exportHeaders(
  records: HistoricalRecord[],
  section: HistoricalSection,
): string[] {
  const rawHeaders = sourceHeaders(records)
  const systemHeaders =
    section === 'documents' ? documentSystemColumns : paperSystemColumns
  const headers = [...rawHeaders]
  for (const header of systemHeaders) {
    const key = normalizeHistoricalHeader(header)
    if (!headers.some((existing) => normalizeHistoricalHeader(existing) === key)) {
      headers.push(header)
    }
  }
  return headers
}

function historicalRow(
  record: HistoricalRecord,
  headers: string[],
): Array<HistoricalCell> {
  const valuesByHeader = new Map(
    record.columnHeaders.map((header, index) => [
      header,
      record.rowValues[index] ?? null,
    ]),
  )

  return headers.map((header) =>
    normalizeHistoricalHeader(header) === 'ORIGENDELREGISTRO'
      ? 'Historial Excel'
      : valuesByHeader.get(header) ?? null,
  )
}

function documentSystemValue(
  header: string,
  document: NotarialDocument,
): HistoricalCell | undefined {
  const key = normalizeHistoricalHeader(header)
  if (key === 'TIPODEDOCUMENTO') return document.documentType
  if (key === 'ACTO') return document.act
  if (key.includes('ADQUIRIENTE') || key.includes('CLIENTE')) return document.buyer
  if (key.includes('SOLICITUD')) return document.requestNumber
  if (key === 'ESTADO') return document.status
  if (key.includes('CELULAR') || key.includes('TELEFONO')) return document.phone
  if (key.includes('TICKET') || key.includes('IRPE')) return document.irpeTicket
  if (key.includes('RESPONSABLE')) return document.responsible

  switch (key) {
    case 'NEPDOCUMENTO':
      return document.documentNumber
    case 'NDEMINUTA':
      return document.minuteNumber
    case 'CODIGODEACTO':
      return document.actCode
    case 'FECHADEREGISTRO':
      return document.createdAt
    case 'FOJASASIGNADAS':
      return document.paperFaces
        .map((face) => (
          `${face.collegeNumber} ${face.side.toLowerCase()} ` +
          `(privado ${formatPrivateNumber(face.privateNumber, face.privateWidth)})`
        ))
        .join('; ')
    case 'OBSERVACIONES':
      return document.observations
    default:
      return undefined
  }
}

function documentRow(
  document: NotarialDocument,
  headers: string[],
): Array<HistoricalCell> {
  return headers.map((header) =>
    normalizeHistoricalHeader(header) === 'ORIGENDELREGISTRO'
      ? 'Sistema'
      : documentSystemValue(header, document) ?? null,
  )
}

function paperSystemValue(
  header: string,
  batch: PaperBatch,
): HistoricalCell | undefined {
  const key = normalizeHistoricalHeader(header)
  if (key === 'SERIE') return batch.series
  if (key === 'DESDE') return batch.collegeStart
  if (key === 'HASTA') return batch.collegeEnd
  if (key.includes('NUMERACION')) {
    return `${formatPrivateNumber(batch.privateStart, batch.privateWidth)}-${formatPrivateNumber(batch.privateEnd, batch.privateWidth)}`
  }
  if (key === 'DETALLE') return batch.detail || batch.documentType
  if (key.includes('RESPONSABLE')) return batch.responsible
  if (key === 'FECHA') return batch.receivedOn

  switch (key) {
    case 'TIPODEDOCUMENTO':
      return batch.documentType
    case 'CAPACIDADCARAS':
      return batchCapacity(batch)
    case 'CARASASIGNADAS':
      return batch.allocatedFaces
    case 'CARASDISPONIBLES':
      return batchCapacity(batch) - batch.allocatedFaces
    case 'FECHADEREGISTROENSISTEMA':
      return batch.createdAt
    default:
      return undefined
  }
}

function paperRow(
  batch: PaperBatch,
  headers: string[],
): Array<HistoricalCell> {
  return headers.map((header) => {
    if (normalizeHistoricalHeader(header) === 'ORIGENDELREGISTRO') return 'Sistema'
    return paperSystemValue(header, batch) ?? null
  })
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function exportHistoricalSection(
  section: HistoricalSection,
  records: HistoricalRecord[],
  documents: NotarialDocument[],
  batches: PaperBatch[],
): Promise<{ historyRows: number; systemRows: number }> {
  const sectionRecords = records.filter(
    (record) =>
      record.section === section &&
      (section !== 'paper' || !isPaperTitleRecord(record)),
  )
  const headers = exportHeaders(sectionRecords, section)
  const systemRows =
    section === 'documents'
      ? [...documents]
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((document) => documentRow(document, headers))
      : [...batches]
          .sort(
            (a, b) =>
              a.receivedOn.localeCompare(b.receivedOn) ||
              a.createdAt.localeCompare(b.createdAt),
          )
          .map((batch) => paperRow(batch, headers))
  const rows = [
    headers,
    ...sectionRecords.map((record) => historicalRow(record, headers)),
    ...systemRows,
  ]
  const sheet = section === 'documents' ? 'Escrituras' : 'Papel notarial'
  const fileName = `${section === 'documents' ? 'escrituras' : 'papel-notarial'}-completo-${new Date().toISOString().slice(0, 10)}.xlsx`
  const blob = await writeExcelFile([{ sheet, data: rows }]).toBlob()
  downloadBlob(blob, fileName)
  return { historyRows: sectionRecords.length, systemRows: systemRows.length }
}
