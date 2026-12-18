import {
  createClient,
  type Session,
  type SupabaseClient,
} from '@supabase/supabase-js'
import {
  type CompletionDetails,
  type HistoricalCell,
  type HistoricalRecord,
  type HistoricalSection,
  type NewDocument,
  type NewHistoricalRecord,
  type NewPaperBatch,
  type NotarialAct,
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
    actCode: String(row.act_code ?? ''),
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

function mapHistoricalRecord(row: Record<string, unknown>): HistoricalRecord {
  const columnHeaders = Array.isArray(row.column_headers)
    ? row.column_headers.map(String)
    : []
  const rowValues: HistoricalCell[] = Array.isArray(row.raw_data)
    ? row.raw_data.map((value) => {
        if (
          value === null ||
          typeof value === 'string' ||
          typeof value === 'number' ||
          typeof value === 'boolean'
        ) {
          return value
        }
        return String(value)
      })
    : []

  return {
    id: String(row.id),
    section: row.section as HistoricalSection,
    sourceFile: String(row.source_file),
    sourceSheet: String(row.source_sheet),
    sourceRow: Number(row.source_row),
    columnHeaders,
    rowValues,
    createdAt: String(row.created_at),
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
  isConfigured: Boolean(supabase),

  async getSession(): Promise<Session | null> {
    const { data: result, error } = await requireSupabase().auth.getSession()
    if (error) throw error
    return result.session
  },

  onAuthStateChange(
    callback: (session: Session | null) => void,
  ) {
    const { data: result } = requireSupabase().auth.onAuthStateChange(
      (_event, session) => callback(session),
    )
    return result.subscription
  },

  onAllocationChange(
    callback: () => void,
    onError: (error: Error) => void,
  ): () => void {
    const client = requireSupabase()
    const channel = client
      .channel('notarial-allocation-updates')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notarial_documents' },
        callback,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'paper_batches' },
        callback,
      )
      .subscribe((status, error) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onError(
            error instanceof Error
              ? error
              : new Error(`Falló la actualización en tiempo real: ${status}.`),
          )
        }
      })

    return () => {
      void client.removeChannel(channel)
    }
  },

  async signIn(email: string, password: string): Promise<void> {
    const { error } = await requireSupabase().auth.signInWithPassword({
      email,
      password,
    })
    if (error) throw error
  },

  async signOut(): Promise<void> {
    const { error } = await requireSupabase().auth.signOut()
    if (error) throw error
  },

  async listBatches(): Promise<PaperBatch[]> {
    const { data: rows, error } = await requireSupabase()
      .from('paper_batches')
      .select('*')
      .order('received_on', { ascending: false })
    if (error) throw error
    return (rows ?? []).map((row) => mapBatch(row as Record<string, unknown>))
  },

  async listNotarialActs(): Promise<NotarialAct[]> {
    const { data: rows, error } = await requireSupabase()
      .from('notarial_acts')
      .select('code, name')
      .eq('active', true)
      .order('code')
    if (error) throw error
    return (rows ?? []).map((row) => ({
      code: String(row.code),
      name: String(row.name),
    }))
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

  async listHistoricalRecords(
    section: HistoricalSection,
  ): Promise<HistoricalRecord[]> {
    const client = requireSupabase()
    const records: HistoricalRecord[] = []
    const pageSize = 1000

    for (let offset = 0; ; offset += pageSize) {
      const { data: rows, error } = await client
        .from('historical_records')
        .select(
          'id, section, source_file, source_sheet, source_row, column_headers, raw_data, created_at',
        )
        .eq('section', section)
        .order('source_sheet')
        .order('source_row')
        .range(offset, offset + pageSize - 1)
      if (error) throw error
      records.push(
        ...(rows ?? []).map((row) =>
          mapHistoricalRecord(row as Record<string, unknown>),
        ),
      )
      if ((rows ?? []).length < pageSize) return records
    }
  },

  async importHistoricalRecords(
    records: NewHistoricalRecord[],
  ): Promise<number> {
    const client = requireSupabase()
    const section = records[0]?.section
    if (!section || records.some((record) => record.section !== section)) {
      throw new Error('El archivo debe contener filas de una sola sección.')
    }

    const payload = records.map((record) => ({
      source_file: record.sourceFile,
      source_sheet: record.sourceSheet,
      source_row: record.sourceRow,
      column_headers: record.columnHeaders,
      raw_data: record.rowValues,
    }))
    const { data: imported, error } = await client.rpc(
      'replace_historical_records',
      {
        p_section: section,
        p_records: payload,
      },
    )
    if (error) {
      throw new Error(`No se pudo reemplazar el historial. ${error.message}`)
    }

    return Number(imported)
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
    const client = requireSupabase()
    let id: string | null

    if (input.documentType === 'EP') {
      if (input.hasMinute === null) {
        throw new Error('Indica si la escritura tiene minuta.')
      }
      const { data: registeredId, error } = await client.rpc(
        'register_ep_document_with_numbering',
        {
          p_has_minute: input.hasMinute,
          p_act_code: input.actCode || null,
          p_status: input.status,
          p_act: input.act,
          p_buyer: input.buyer,
          p_observations: input.observations.trim() || null,
          p_responsible: input.responsible,
          p_phone: input.phone,
          p_requested_faces: input.requestedFaces,
        },
      )
      if (error) throw error
      id = registeredId
    } else {
      const { data: registeredId, error } = await client.rpc(
        'register_notarial_document_with_status',
        {
          p_document_type: input.documentType,
          p_document_number: input.documentNumber,
          p_minute_number: input.minuteNumber || null,
          p_status: input.status,
          p_act: input.act,
          p_buyer: input.buyer,
          p_observations: input.observations.trim() || null,
          p_responsible: input.responsible,
          p_phone: input.phone,
          p_requested_faces: input.requestedFaces,
        },
      )
      if (error) throw error
      id = registeredId
    }

    const created = (await this.listDocuments()).find((item) => item.id === id)
    if (!created) throw new Error('Se guardó el documento pero no se pudo recuperar su asignación.')
    return created
  },

  async updateDocument(id: string, input: NewDocument): Promise<void> {
    const { error } = await requireSupabase().rpc('update_notarial_document_with_act_code', {
      p_document_id: id,
      p_document_type: input.documentType,
      p_document_number: input.documentNumber,
      p_minute_number: input.minuteNumber || null,
      p_act: input.act,
      p_act_code: input.actCode || null,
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
