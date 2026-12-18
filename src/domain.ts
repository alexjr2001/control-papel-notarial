export type DocumentType = 'EP' | 'NC' | 'TV'
export type LegacyDocumentStatus =
  | 'Pendiente'
  | 'En trámite'
  | 'Observada'
  | 'Finalizada'
  | 'Anulada'
export type DocumentStatus =
  | 'ENVIADO'
  | 'INSCRITO'
  | 'OBSERVADO'
  | 'LIQUIDADO'
  | 'TACHADO'
  | LegacyDocumentStatus
export type PaperSide = 'Cara' | 'Vuelta'

export interface PaperBatch {
  id: string
  series: string
  collegeStart: number
  collegeEnd: number
  privateStart: number
  privateEnd: number
  privateWidth: number
  documentType: DocumentType
  detail: string
  responsible: string
  receivedOn: string
  allocatedFaces: number
  createdAt: string
}

export interface PaperFace {
  id: string
  documentId: string
  batchId: string
  order: number
  collegeNumber: number
  privateNumber: number
  privateWidth: number
  side: PaperSide
}

export interface NotarialDocument {
  id: string
  documentType: DocumentType
  documentNumber: string
  minuteNumber: string
  act: string
  actCode: string
  buyer: string
  observations: string
  responsible: string
  phone: string
  requestNumber: string
  status: DocumentStatus
  irpeTicket: string
  requestedFaces: number | null
  createdAt: string
  assignedAt: string | null
  paperFaces: PaperFace[]
}

export interface NewPaperBatch {
  series: string
  collegeStart: number
  collegeEnd: number
  privateStart: number
  privateEnd: number
  privateWidth: number
  documentType: DocumentType
  detail: string
  responsible: string
  receivedOn: string
}

export interface NewDocument {
  documentType: DocumentType
  documentNumber: string
  minuteNumber: string
  hasMinute: boolean | null
  status: DocumentStatus
  act: string
  actCode: string
  buyer: string
  observations: string
  responsible: string
  phone: string
  requestedFaces: number
}

export interface NotarialAct {
  code: string
  name: string
}

export interface CompletionDetails {
  requestNumber: string
  status: DocumentStatus
  irpeTicket: string
  observations: string
  requestedFaces: number
}

export type HistoricalSection = 'documents' | 'paper'
export type HistoricalCell = string | number | boolean | null

export interface NewHistoricalRecord {
  section: HistoricalSection
  sourceFile: string
  sourceSheet: string
  sourceRow: number
  columnHeaders: string[]
  rowValues: HistoricalCell[]
}

export interface HistoricalRecord extends NewHistoricalRecord {
  id: string
  createdAt: string
}

export const documentTypeNames: Record<DocumentType, string> = {
  EP: 'Escritura pública',
  NC: 'No contencioso',
  TV: 'Transferencia vehicular',
}

export const documentStatuses: Exclude<DocumentStatus, LegacyDocumentStatus>[] = [
  'ENVIADO',
  'INSCRITO',
  'OBSERVADO',
  'LIQUIDADO',
  'TACHADO',
]

export const legacyDocumentStatuses: LegacyDocumentStatus[] = [
  'Pendiente',
  'En trámite',
  'Observada',
  'Finalizada',
  'Anulada',
]

export function formatPrivateNumber(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

export function batchCapacity(batch: PaperBatch): number {
  return (batch.collegeEnd - batch.collegeStart + 1) * 2
}

export function remainingFaces(batch: PaperBatch): number {
  return Math.max(0, batchCapacity(batch) - batch.allocatedFaces)
}

export function summarizeInventory(batches: PaperBatch[]) {
  const totalFaces = batches.reduce((sum, batch) => sum + batchCapacity(batch), 0)
  const allocatedFaces = batches.reduce((sum, batch) => sum + batch.allocatedFaces, 0)
  const availableFaces = batches.reduce(
    (sum, batch) => sum + remainingFaces(batch),
    0,
  )
  const availableSheets = batches.reduce(
    (sum, batch) => sum + Math.ceil(remainingFaces(batch) / 2),
    0,
  )

  return {
    allocatedFaces,
    availableFaces,
    availableSheets,
    usedPercent: totalFaces
      ? Math.min(100, Math.max(0, (allocatedFaces / totalFaces) * 100))
      : 0,
  }
}

export function previewPaperFaces(
  batches: PaperBatch[],
  documentType: DocumentType,
  count: number,
): { faces: PaperFace[]; missingFaces: number } {
  let missingFaces = Math.max(0, count)
  const faces: PaperFace[] = []
  const eligibleBatches = batches
    .filter((batch) => batch.documentType === documentType)
    .sort(
      (a, b) =>
        a.receivedOn.localeCompare(b.receivedOn) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    )

  for (const batch of eligibleBatches) {
    let faceIndex = batch.allocatedFaces
    while (faceIndex < batchCapacity(batch) && missingFaces > 0) {
      const order = faces.length + 1
      faces.push({
        id: `preview-${order}`,
        documentId: 'preview',
        batchId: batch.id,
        order,
        collegeNumber: batch.collegeStart + Math.floor(faceIndex / 2),
        privateNumber: batch.privateStart + Math.floor(faceIndex / 2),
        privateWidth: batch.privateWidth,
        side: faceIndex % 2 === 0 ? 'Cara' : 'Vuelta',
      })
      faceIndex += 1
      missingFaces -= 1
    }
    if (missingFaces === 0) break
  }

  return { faces, missingFaces }
}

export function formatPaperFace(face: PaperFace): string {
  return `${face.collegeNumber} ${face.side.toLowerCase()}`
}
