import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  type CompletionDetails,
  type NewDocument,
  type NewPaperBatch,
  type NotarialDocument,
  type PaperBatch,
  type PaperFace,
} from './domain'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null

function mapBatch(row: Record<string, unknown>): PaperBatch {
  return {
    id: String(row.id),
    series: String(row.series),
    collegeStart: Number(row.college_start),
    collegeEnd: Number(row.college_end),
    privateStart: Number(row.private_start),
    privateEnd: Number(row.private_end),
    privateWidth: Number(row.private_width),
    documentType: row.document_type as PaperBatch['documentType'],
    detail: String(row.detail ?? ''),
    responsible: String(row.responsible),
    receivedOn: String(row.received_on),
    allocatedFaces: Number(row.allocated_faces),
    createdAt: String(row.created_at),
  }
}

function mapFace(row: Record<string, unknown>): PaperFace {
  return {
    id: String(row.id),
    documentId: String(row.document_id),
    batchId: String(row.batch_id),
    order: Number(row.face_order),
    collegeNumber: Number(row.college_number),
    privateNumber: Number(row.private_number),
    privateWidth: Number(row.private_width),
    side: row.side as PaperFace['side'],
  }
}

function mapDocument(
  row: Record<string, unknown>,
  paperFaces: PaperFace[] = [],
): NotarialDocument {
  return {
    id: String(row.id),
    documentType: row.document_type as NotarialDocument['documentType'],
    documentNumber: String(row.document_number),
    minuteNumber: String(row.minute_number ?? ''),
    act: String(row.act),
    buyer: String(row.buyer),
    observations: String(row.observations ?? ''),
    responsible: String(row.responsible),
    phone: String(row.phone),
    requestNumber: String(row.request_number ?? ''),
    status: row.status as NotarialDocument['status'],
    irpeTicket: String(row.irpe_ticket ?? ''),
    requestedFaces:
      row.requested_faces === null || row.requested_faces === undefined
        ? null
        : Number(row.requested_faces),
    createdAt: String(row.created_at),
    assignedAt: row.assigned_at ? String(row.assigned_at) : null,
    paperFaces,
  }
}

function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en .env.local.',
    )
  }
  return supabase
}

export const data = {
  async listBatches(): Promise<PaperBatch[]> {
    const { data: rows, error } = await requireSupabase()
      .from('paper_batches')
      .select('*')
      .order('received_on', { ascending: false })
    if (error) throw error
    return (rows ?? []).map((row) => mapBatch(row as Record<string, unknown>))
  },

  async listDocuments(): Promise<NotarialDocument[]> {
    const client = requireSupabase()
    const [{ data: rows, error }, { data: faceRows, error: faceError }] =
      await Promise.all([
        client.from('notarial_documents').select('*').order('created_at', { ascending: false }),
        client.from('paper_face_allocations').select('*').order('face_order'),
      ])
    if (error) throw error
    if (faceError) throw faceError
    const facesByDocument = new Map<string, PaperFace[]>()
    ;(faceRows ?? []).forEach((row) => {
      const face = mapFace(row as Record<string, unknown>)
      facesByDocument.set(face.documentId, [
        ...(facesByDocument.get(face.documentId) ?? []),
        face,
      ])
    })
    return (rows ?? []).map((row) =>
      mapDocument(
        row as Record<string, unknown>,
        facesByDocument.get(String(row.id)) ?? [],
      ),
    )
  },

  async addBatch(input: NewPaperBatch): Promise<void> {
    const { error } = await requireSupabase().from('paper_batches').insert({
      series: input.series,
      college_start: input.collegeStart,
      college_end: input.collegeEnd,
      private_start: input.privateStart,
      private_end: input.privateEnd,
      private_width: input.privateWidth,
      document_type: input.documentType,
      detail: input.detail,
      responsible: input.responsible,
      received_on: input.receivedOn,
    })
    if (error) throw error
  },

  async createDocument(input: NewDocument): Promise<NotarialDocument> {
    const { data: id, error } = await requireSupabase().rpc('register_notarial_document_with_observations', {
      p_document_type: input.documentType,
      p_document_number: input.documentNumber,
      p_minute_number: input.minuteNumber || null,
      p_act: input.act,
      p_buyer: input.buyer,
      p_observations: input.observations.trim() || null,
      p_responsible: input.responsible,
      p_phone: input.phone,
      p_requested_faces: input.requestedFaces,
    })
    if (error) throw error
    const created = (await this.listDocuments()).find((item) => item.id === id)
    if (!created) throw new Error('Se guardó el documento pero no se pudo recuperar su asignación.')
    return created
  },

  async updateDocument(id: string, input: NewDocument): Promise<void> {
    const { error } = await requireSupabase().rpc('update_notarial_document_with_observations', {
      p_document_id: id,
      p_document_type: input.documentType,
      p_document_number: input.documentNumber,
      p_minute_number: input.minuteNumber || null,
      p_act: input.act,
      p_buyer: input.buyer,
      p_observations: input.observations.trim() || null,
      p_responsible: input.responsible,
      p_phone: input.phone,
      p_requested_faces: input.requestedFaces,
    })
    if (error) throw error
  },

  async completeDocument(
    id: string,
    details: CompletionDetails,
  ): Promise<void> {
    const { error } = await requireSupabase().rpc('complete_notarial_document_with_observations', {
      p_document_id: id,
      p_request_number: details.requestNumber || null,
      p_status: details.status,
      p_irpe_ticket: details.irpeTicket || null,
      p_observations: details.observations.trim() || null,
      p_requested_faces: details.requestedFaces,
    })
    if (error) throw error
  },
}
