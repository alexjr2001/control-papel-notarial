export type DocumentType = 'EP' | 'NC' | 'TV'
export type DocumentStatus =
  | 'Pendiente'
  | 'En trámite'
  | 'Observada'
  | 'Finalizada'
  | 'Anulada'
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
  act: string
  buyer: string
  observations: string
  responsible: string
  phone: string
  requestedFaces: number
}

export interface CompletionDetails {
  requestNumber: string
  status: DocumentStatus
  irpeTicket: string
  observations: string
  requestedFaces: number
}

export const documentTypeNames: Record<DocumentType, string> = {
  EP: 'Escritura pública',
  NC: 'No contencioso',
  TV: 'Transferencia vehicular',
}

export const documentStatuses: DocumentStatus[] = [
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

export function formatPaperFace(face: PaperFace): string {
  return `${face.collegeNumber} ${face.side.toLowerCase()}`
}
