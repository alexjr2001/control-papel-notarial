import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardList,
  Clock3,
  FileCheck2,
  FileText,
  Filter,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldAlert,
  Stamp,
  X,
} from 'lucide-react'
import {
  documentStatuses,
  documentTypeNames,
  formatPaperFace,
  formatPrivateNumber,
  legacyDocumentStatuses,
  previewPaperFaces,
  summarizeInventory,
  type CompletionDetails,
  type DocumentStatus,
  type DocumentType,
  type HistoricalRecord,
  type HistoricalSection,
  type NewDocument,
  type NotarialAct,
  type NotarialDocument,
  type PaperBatch,
  type PaperFace,
} from './domain'
import { data } from './data'
import { HistoricalTable } from './HistoricalTable'
import type { Session } from '@supabase/supabase-js'
import './App.css'

type ViewName = 'documents' | 'inventory'
type Notice = { tone: 'success' | 'error'; message: string }

const emptyDocument: NewDocument = {
  documentType: 'EP',
  documentNumber: '',
  minuteNumber: '',
  hasMinute: null,
  status: 'ENVIADO',
  act: '',
  actCode: '',
  buyer: '',
  observations: '',
  responsible: '',
  phone: '',
  requestedFaces: 1,
}

const emptyCompletion: CompletionDetails = {
  requestNumber: '',
  status: 'ENVIADO',
  irpeTicket: '',
  observations: '',
  requestedFaces: 1,
}

const emptyBatch = {
  series: '',
  collegeStart: '',
  collegeEnd: '',
  privateStart: '',
  privateEnd: '',
  documentType: 'EP' as DocumentType,
  responsible: '',
  receivedOn: new Date().toISOString().slice(0, 10),
}

function dateLabel(date: string): string {
  return new Intl.DateTimeFormat('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${date.slice(0, 10)}T12:00:00`))
}

function todayLabel(): string {
  return new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
  }).format(new Date()).toLocaleUpperCase('es')
}

function relativeLabel(date: string): string {
  const days = Math.floor(
    (Date.now() - new Date(date).getTime()) / (1000 * 60 * 60 * 24),
  )
  if (days <= 0) return 'Hoy'
  if (days === 1) return 'Ayer'
  return `Hace ${days} días`
}

function folioLabel(face: PaperFace | undefined): string {
  if (!face) return '—'
  return `${formatPrivateNumber(face.privateNumber, face.privateWidth)} ${face.side.toLowerCase()}`
}

function collegeFolioLabel(face: PaperFace | undefined): string {
  if (!face) return ''
  return `${face.collegeNumber} ${face.side.toLowerCase()}`
}

function StockWarnings({ batches }: { batches: PaperBatch[] }) {
  if (!batches.length) return null

  const warnings: string[] = []
  const total = summarizeInventory(batches)
  if (total.availableSheets <= 100) {
    warnings.push(`En total quedan ${total.availableSheets} hojas (aviso: 100).`)
  }

  for (const type of ['EP', 'NC', 'TV'] as DocumentType[]) {
    const typeBatches = batches.filter((batch) => batch.documentType === type)
    const remaining = summarizeInventory(typeBatches).availableSheets
    const threshold = type === 'EP' ? 50 : 10
    if (remaining <= threshold) {
      warnings.push(`${type}: quedan ${remaining} hojas (aviso: ${threshold}).`)
    }
  }

  if (!warnings.length) return null

  return (
    <div className="inventory-alert" role="status" aria-live="polite">
      <ShieldAlert size={17} />
      <div>
        <strong>Poco papel notarial</strong>
        {warnings.map((warning) => <span key={warning}>{warning}</span>)}
      </div>
    </div>
  )
}

function statusClass(status: DocumentStatus): string {
  return status.toLowerCase().replaceAll(' ', '-')
}

function normalizeActSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
}

function ActPicker({
  value,
  code,
  acts,
  onChange,
}: {
  value: string
  code: string
  acts: NotarialAct[]
  onChange: (act: string, actCode: string) => void
}) {
  const [query, setQuery] = useState(value)
  const [open, setOpen] = useState(false)
  const filteredActs = useMemo(() => {
    const needle = normalizeActSearch(query.trim())
    return acts
      .filter(
        (act) =>
          !needle ||
          normalizeActSearch(`${act.code} ${act.name}`).includes(needle),
      )
      .slice(0, 12)
  }, [acts, query])

  function updateQuery(nextQuery: string) {
    setQuery(nextQuery)
    const exactMatch = acts.find(
      (act) =>
        normalizeActSearch(act.name) === normalizeActSearch(nextQuery.trim()) ||
        normalizeActSearch(act.code) === normalizeActSearch(nextQuery.trim()),
    )
    if (exactMatch) {
      setQuery(exactMatch.name)
      onChange(exactMatch.name, exactMatch.code)
      setOpen(false)
      return
    }
    onChange(nextQuery, '')
    setOpen(true)
  }

  function chooseAct(act: NotarialAct) {
    setQuery(act.name)
    onChange(act.name, act.code)
    setOpen(false)
  }

  return (
    <div
      className="act-picker"
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setOpen(false)
        }
      }}
    >
      <input
        id="act"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="notarial-act-options"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => updateQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false)
          if (event.key === 'Enter' && open && filteredActs.length) {
            event.preventDefault()
            chooseAct(filteredActs[0])
          }
        }}
        placeholder="Buscar acto por nombre o código..."
        autoComplete="off"
        required
      />
      {code && <small className="field-note">Código asignado: {code}</small>}
      {open && (
        <div
          id="notarial-act-options"
          className="act-picker-options"
          role="listbox"
        >
          {filteredActs.length ? (
            filteredActs.map((act) => (
              <button
                type="button"
                role="option"
                aria-selected={code === act.code}
                key={act.code}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseAct(act)}
              >
                <span>{act.name}</span>
                <strong>{act.code}</strong>
              </button>
            ))
          ) : (
            <div className="act-picker-empty">
              No aparece en el catálogo. Puedes guardar el acto escrito manualmente.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function App() {
  const [view, setView] = useState<ViewName>('documents')
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(Boolean(data.isConfigured))
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [documents, setDocuments] = useState<NotarialDocument[]>([])
  const [batches, setBatches] = useState<PaperBatch[]>([])
  const [notarialActs, setNotarialActs] = useState<NotarialAct[]>([])
  const [historicalDocuments, setHistoricalDocuments] = useState<HistoricalRecord[]>([])
  const [historicalPaper, setHistoricalPaper] = useState<HistoricalRecord[]>([])
  const [importingHistory, setImportingHistory] = useState<HistoricalSection | null>(null)
  const [exportingHistory, setExportingHistory] = useState<HistoricalSection | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'Todos' | DocumentType>('Todos')
  const [statusFilter, setStatusFilter] = useState<'Todos' | DocumentStatus>('Todos')
  const [documentModal, setDocumentModal] = useState(false)
  const [editingDocument, setEditingDocument] = useState<NotarialDocument | null>(null)
  const [documentDraft, setDocumentDraft] = useState<NewDocument>(emptyDocument)
  const [confirmationDocument, setConfirmationDocument] =
    useState<NewDocument | null>(null)
  const [registrationReceipt, setRegistrationReceipt] =
    useState<NotarialDocument | null>(null)
  const [completionDocument, setCompletionDocument] =
    useState<NotarialDocument | null>(null)
  const [completionDraft, setCompletionDraft] =
    useState<CompletionDetails>(emptyCompletion)
  const [batchModal, setBatchModal] = useState(false)
  const [batchDraft, setBatchDraft] = useState(emptyBatch)
  const [detailDocument, setDetailDocument] =
    useState<NotarialDocument | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const sessionUserId = session?.user.id

  const refresh = useCallback(async (includeHistory = false) => {
    try {
      if (includeHistory) {
        const [
          nextDocuments,
          nextBatches,
          nextNotarialActs,
          nextHistoricalDocuments,
          nextHistoricalPaper,
        ] = await Promise.all([
          data.listDocuments(),
          data.listBatches(),
          data.listNotarialActs(),
          data.listHistoricalRecords('documents'),
          data.listHistoricalRecords('paper'),
        ])
        setDocuments(nextDocuments)
        setBatches(nextBatches)
        setNotarialActs(nextNotarialActs)
        setHistoricalDocuments(nextHistoricalDocuments)
        setHistoricalPaper(nextHistoricalPaper)
      } else {
        const [nextDocuments, nextBatches] = await Promise.all([
          data.listDocuments(),
          data.listBatches(),
        ])
        setDocuments(nextDocuments)
        setBatches(nextBatches)
      }
    } catch (error) {
      setNotice({
        tone: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'No se pudieron cargar los datos.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!data.isConfigured) return

    let active = true
    const subscription = data.onAuthStateChange((nextSession) => {
      if (!active) return
      setSession(nextSession)
      setAuthLoading(false)
      if (nextSession) {
        setAuthError(null)
      } else {
        setDocuments([])
        setBatches([])
        setNotarialActs([])
        setHistoricalDocuments([])
        setHistoricalPaper([])
        setLoading(false)
      }
    })

    void data
      .getSession()
      .then((currentSession) => {
        if (active) {
          setSession(currentSession)
          setLoading(Boolean(currentSession))
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAuthError(
            error instanceof Error
              ? error.message
              : 'No se pudo verificar la sesión.',
          )
        }
      })
      .finally(() => {
        if (active) setAuthLoading(false)
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!sessionUserId) return

    let active = true
    Promise.all([
      data.listDocuments(),
      data.listBatches(),
      data.listNotarialActs(),
      data.listHistoricalRecords('documents'),
      data.listHistoricalRecords('paper'),
    ])
      .then(([nextDocuments, nextBatches, nextNotarialActs, nextHistoricalDocuments, nextHistoricalPaper]) => {
        if (!active) return
        setDocuments(nextDocuments)
        setBatches(nextBatches)
        setNotarialActs(nextNotarialActs)
        setHistoricalDocuments(nextHistoricalDocuments)
        setHistoricalPaper(nextHistoricalPaper)
      })
      .catch((error: unknown) => {
        if (!active) return
        setNotice({
          tone: 'error',
          message:
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los datos.',
        })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [sessionUserId])

  useEffect(() => {
    if (!sessionUserId) return

    let refreshTimer: number | null = null
    const unsubscribe = data.onAllocationChange(
      () => {
        if (refreshTimer !== null) window.clearTimeout(refreshTimer)
        refreshTimer = window.setTimeout(() => void refresh(), 150)
      },
      (error) => {
        showNotice(
          `No se pudieron actualizar en tiempo real las reservas: ${error.message}`,
          'error',
        )
      },
    )

    return () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer)
      unsubscribe()
    }
  }, [sessionUserId, refresh])

  const filteredDocuments = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('es')
    return documents.filter((doc) => {
      const matchesSearch =
        !needle ||
        [
          doc.documentNumber,
          doc.minuteNumber,
          doc.act,
          doc.actCode,
          doc.buyer,
          doc.responsible,
          doc.requestNumber,
          doc.phone,
        ].some((value) => value.toLocaleLowerCase('es').includes(needle))
      return (
        matchesSearch &&
        (typeFilter === 'Todos' || doc.documentType === typeFilter) &&
        (statusFilter === 'Todos' || doc.status === statusFilter)
      )
    })
  }, [documents, search, typeFilter, statusFilter])

  const totalDocuments = documents.length
  const inProgressCount = documents.filter((doc) => doc.status === 'ENVIADO').length
  const pendingCount = documents.filter((doc) => doc.status === 'OBSERVADO').length
  const completedCount = documents.filter((doc) => doc.status === 'INSCRITO').length
  const liquidatedCount = documents.filter((doc) => doc.status === 'LIQUIDADO').length
  const struckCount = documents.filter((doc) => doc.status === 'TACHADO').length
  const completionPreview =
    completionDocument && !completionDocument.paperFaces.length
      ? previewPaperFaces(
          batches,
          completionDocument.documentType,
          completionDraft.requestedFaces,
        )
      : null
  const registrationPreview = documentModal
    ? previewPaperFaces(batches, documentDraft.documentType, documentDraft.requestedFaces)
    : null
  const confirmationPreview = confirmationDocument
    ? previewPaperFaces(
        batches,
        confirmationDocument.documentType,
        confirmationDocument.requestedFaces,
      )
    : null

  function showNotice(message: string, tone: Notice['tone'] = 'success') {
    setNotice({ message, tone })
    window.setTimeout(() => setNotice(null), 4200)
  }

  function startCreateDocument() {
    setEditingDocument(null)
    setDocumentDraft(emptyDocument)
    setConfirmationDocument(null)
    setRegistrationReceipt(null)
    setDocumentModal(true)
  }

  function startEditDocument(doc: NotarialDocument) {
    if (doc.paperFaces.length > 0) {
      showNotice('No se puede editar el registro después de asignar papel.', 'error')
      return
    }
    setEditingDocument(doc)
    setDocumentDraft({
      documentType: doc.documentType,
      documentNumber: doc.documentNumber,
      minuteNumber: doc.minuteNumber,
      hasMinute: doc.documentType === 'EP' ? Boolean(doc.minuteNumber) : false,
      status: doc.status,
      act: doc.act,
      actCode: doc.actCode,
      buyer: doc.buyer,
      observations: doc.observations,
      responsible: doc.responsible,
      phone: doc.phone,
      requestedFaces: doc.requestedFaces ?? 1,
    })
    setConfirmationDocument(null)
    setDetailDocument(null)
    setDocumentModal(true)
  }

  function reviewDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setConfirmationDocument({ ...documentDraft })
    setDocumentModal(false)
  }

  async function saveDocument() {
    if (!confirmationDocument) return
    setBusy(true)
    try {
      if (editingDocument) {
        await data.updateDocument(editingDocument.id, confirmationDocument)
        const updated = (await data.listDocuments()).find(
          (document) => document.id === editingDocument.id,
        )
        showNotice(
          updated?.paperFaces.length
            ? `Escritura actualizada. Fojas: ${folioLabel(updated.paperFaces[0])} a ${folioLabel(updated.paperFaces[updated.paperFaces.length - 1])}.`
            : 'Se actualizaron los datos de la escritura.',
        )
      } else {
        const created = await data.createDocument(confirmationDocument)
        setRegistrationReceipt(created)
      }
      setConfirmationDocument(null)
      await refresh()
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : 'No se pudo guardar la escritura.',
        'error',
      )
    } finally {
      setBusy(false)
    }
  }

  function startCompletion(doc: NotarialDocument) {
    setDetailDocument(null)
    setCompletionDocument(doc)
    setCompletionDraft({
      requestNumber: doc.requestNumber,
      status: doc.requestedFaces === null ? 'ENVIADO' : doc.status,
      irpeTicket: doc.irpeTicket,
      observations: doc.observations,
      requestedFaces: doc.requestedFaces ?? 1,
    })
  }

  async function saveCompletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!completionDocument) return
    setBusy(true)
    try {
      await data.completeDocument(completionDocument.id, completionDraft)
      setCompletionDocument(null)
      showNotice(
        completionDocument.paperFaces.length
          ? 'Se actualizaron los datos de seguimiento.'
          : `Papel asignado: ${completionDraft.requestedFaces} caras registradas.`,
      )
      await refresh()
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : 'No se pudo completar la solicitud.',
        'error',
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const collegeStart = Number(batchDraft.collegeStart)
    const collegeEnd = Number(batchDraft.collegeEnd)
    const privateStart = Number(batchDraft.privateStart)
    const privateEnd = Number(batchDraft.privateEnd)
    const collegeLength = collegeEnd - collegeStart
    const privateLength = privateEnd - privateStart
    if (
      !Number.isSafeInteger(collegeStart) ||
      !Number.isSafeInteger(collegeEnd) ||
      !Number.isSafeInteger(privateStart) ||
      !Number.isSafeInteger(privateEnd) ||
      collegeStart < 1 ||
      privateStart < 0 ||
      collegeEnd < collegeStart ||
      privateEnd < privateStart
    ) {
      showNotice('Revisa los rangos: los números deben ser válidos y ascendentes.', 'error')
      return
    }
    if (collegeLength !== privateLength) {
      showNotice('Los rangos del Colegio y privado deben tener la misma cantidad de hojas.', 'error')
      return
    }
    const overlaps = batches.some((batch) => {
      const collegeOverlap =
        collegeStart <= batch.collegeEnd && collegeEnd >= batch.collegeStart
      const privateOverlap =
        batch.documentType === batchDraft.documentType &&
        privateStart <= batch.privateEnd &&
        privateEnd >= batch.privateStart
      return collegeOverlap || privateOverlap
    })
    if (overlaps) {
      showNotice(
        'El rango del Colegio o el rango privado de este tipo se cruza con otro lote.',
        'error',
      )
      return
    }

    setBusy(true)
    try {
      await data.addBatch({
        series: batchDraft.series.trim(),
        collegeStart,
        collegeEnd,
        privateStart,
        privateEnd,
        privateWidth: batchDraft.privateStart.length,
        documentType: batchDraft.documentType,
        detail: batchDraft.documentType,
        responsible: batchDraft.responsible.trim(),
        receivedOn: batchDraft.receivedOn,
      })
      setBatchModal(false)
      setBatchDraft(emptyBatch)
      showNotice('El lote de papel se agregó al inventario.')
      await refresh()
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : 'No se pudo guardar el lote.',
        'error',
      )
    } finally {
      setBusy(false)
    }
  }

  async function signIn(email: string, password: string) {
    setAuthBusy(true)
    setAuthError(null)
    setLoading(true)
    try {
      await data.signIn(email, password)
    } catch (error) {
      setLoading(false)
      setAuthError(
        error instanceof Error ? error.message : 'No se pudo iniciar sesión.',
      )
    } finally {
      setAuthBusy(false)
    }
  }

  async function signOut() {
    try {
      await data.signOut()
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : 'No se pudo cerrar sesión.',
        'error',
      )
    }
  }

  async function importHistory(file: File, section: HistoricalSection) {
    setImportingHistory(section)
    try {
      const { parseHistoricalWorkbook } = await import('./historicalImport')
      const records = await parseHistoricalWorkbook(file, section)
      if (!records.length) {
        throw new Error('El Excel no contiene filas con datos para importar.')
      }
      const count = await data.importHistoricalRecords(records)
      showNotice(`Historial reemplazado con ${count.toLocaleString('es-PE')} filas.`)
      await refresh(true)
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : 'No se pudo importar el historial.',
        'error',
      )
    } finally {
      setImportingHistory(null)
    }
  }

  async function exportHistory(section: HistoricalSection) {
    setExportingHistory(section)
    try {
      const { exportHistoricalSection } = await import('./historicalExport')
      const result = await exportHistoricalSection(
        section,
        section === 'documents' ? historicalDocuments : historicalPaper,
        documents,
        batches,
      )
      showNotice(
        `Excel exportado: ${result.historyRows.toLocaleString('es-PE')} filas históricas y ${result.systemRows.toLocaleString('es-PE')} filas del sistema.`,
      )
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : 'No se pudo exportar el historial.',
        'error',
      )
    } finally {
      setExportingHistory(null)
    }
  }

  function navigate(nextView: ViewName) {
    setView(nextView)
    setMobileMenuOpen(false)
  }

  const navItems = [
    { id: 'documents' as const, label: 'Escrituras', icon: FileText },
    { id: 'inventory' as const, label: 'Papel notarial', icon: Stamp },
  ]

  if (authLoading) {
    return <AccessScreen message="Verificando sesión…" />
  }

  if (!data.isConfigured) {
    return (
      <SignInScreen
        configured={false}
        busy={false}
        error={authError}
        onSignIn={signIn}
      />
    )
  }

  if (!session) {
    return (
      <SignInScreen
        configured
        busy={authBusy}
        error={authError}
        onSignIn={signIn}
      />
    )
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Stamp size={21} strokeWidth={2.2} /></div>
          <div className="brand-copy">
            <strong>Notaria<span>Flow</span></strong>
            <small>GESTIÓN NOTARIAL</small>
          </div>
          <button
            className="icon-button mobile-close"
            aria-label="Cerrar menú"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X size={19} />
          </button>
        </div>

        <div className="office-switcher">
          <div className="office-avatar">CN</div>
          <div className="office-copy">
            <span>Oficina notarial</span>
            <strong>Notaría Central</strong>
          </div>
          <ChevronDown size={16} className="muted-icon" />
        </div>

        <div className="nav-heading">ESPACIO DE TRABAJO</div>
        <nav className="main-nav" aria-label="Navegación principal">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-link ${view === id ? 'nav-active' : ''}`}
              onClick={() => navigate(id)}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="user-profile">
            <div className="user-avatar">
              {(session.user.email?.[0] ?? 'U').toLocaleUpperCase('es')}
            </div>
            <div className="user-copy">
              <strong>{session.user.email ?? 'Usuario autorizado'}</strong>
              <span>Sesión autorizada</span>
            </div>
            <button
              type="button"
              className="icon-button sign-out-button"
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              onClick={() => void signOut()}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            aria-label="Abrir menú"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu size={21} />
          </button>
          <div className="breadcrumb">
            <span>NotariaFlow</span><span className="crumb-slash">/</span>
            <strong>{navItems.find((item) => item.id === view)?.label}</strong>
          </div>
          <div className="topbar-actions">
            <div className="topbar-user">
              <div className="user-avatar small-avatar">
                {(session.user.email?.[0] ?? 'U').toLocaleUpperCase('es')}
              </div>
              <span className="topbar-email">{session.user.email}</span>
            </div>
          </div>
        </header>

        <div className="content-area">
          {view === 'documents' && (
            <DocumentsView
              documents={filteredDocuments}
              totalDocuments={totalDocuments}
              inProgressCount={inProgressCount}
              pendingCount={pendingCount}
              completedCount={completedCount}
              liquidatedCount={liquidatedCount}
              struckCount={struckCount}
              search={search}
              typeFilter={typeFilter}
              statusFilter={statusFilter}
              loading={loading}
              onSearch={setSearch}
              onTypeFilter={setTypeFilter}
              onStatusFilter={setStatusFilter}
              onNewDocument={startCreateDocument}
              onOpenDocument={setDetailDocument}
              historyRecords={historicalDocuments}
              historyLoading={loading}
              historyImporting={importingHistory === 'documents'}
              historyExporting={exportingHistory === 'documents'}
              onImportHistory={importHistory}
              onExportHistory={() => void exportHistory('documents')}
            />
          )}
          {view === 'inventory' && (
            <InventoryView
              batches={batches}
              loading={loading}
              onAddBatch={() => setBatchModal(true)}
              historyRecords={historicalPaper}
              historyImporting={importingHistory === 'paper'}
              historyExporting={exportingHistory === 'paper'}
              onImportHistory={importHistory}
              onExportHistory={() => void exportHistory('paper')}
            />
          )}
        </div>

        <footer className="app-footer">
          <span>© 2026 NotariaFlow</span>
          <span className="footer-status"><span /> Sistema operativo</span>
          <span>Hecho para una gestión notarial más simple</span>
        </footer>
      </main>

      {notice && (
        <div className={`toast toast-${notice.tone}`} role="status">
          {notice.tone === 'success' ? <Check size={17} /> : <ShieldAlert size={17} />}
          <span>{notice.message}</span>
          <button className="icon-button" aria-label="Cerrar aviso" onClick={() => setNotice(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      {documentModal && (
        <Modal
          title={editingDocument ? 'Editar escritura' : 'Registrar escritura'}
          subtitle="Ingresa los datos y la cantidad de caras. Las fojas se asignarán al guardar."
          onClose={() => setDocumentModal(false)}
        >
          <form className="form-grid" onSubmit={reviewDocument}>
            <div className="form-field">
              <label htmlFor="documentType">Tipo de documento</label>
              <select
                id="documentType"
                value={documentDraft.documentType}
                disabled={Boolean(editingDocument)}
                onChange={(event) => {
                  const documentType = event.currentTarget.value as DocumentType
                  setDocumentDraft((current) => {
                    return {
                      ...current,
                      documentType,
                      documentNumber:
                        documentType === 'EP' ? '' : current.documentNumber,
                      minuteNumber: '',
                      hasMinute: documentType === 'EP' ? null : false,
                      actCode: '',
                    }
                  })
                }}
              >
                {Object.entries(documentTypeNames).map(([type, label]) => (
                  <option value={type} key={type}>{type} — {label}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="documentNumber">
                {documentDraft.documentType === 'EP' ? 'N.º de escritura' : 'N.º de documento'}
                {documentDraft.documentType !== 'EP' && <span className="required"> *</span>}
              </label>
              {documentDraft.documentType === 'EP' ? (
                <div className="numbering-note">
                  {editingDocument
                    ? `Número asignado: ${documentDraft.documentNumber}`
                    : 'El sistema asignará el número al guardar.'}
                </div>
              ) : (
                <input
                  id="documentNumber"
                  value={documentDraft.documentNumber}
                  onChange={(event) =>
                    setDocumentDraft({
                      ...documentDraft,
                      documentNumber: event.target.value,
                    })
                  }
                  placeholder="Ej. 2481"
                  required
                />
              )}
            </div>
            {documentDraft.documentType === 'EP' && (
              <div className="form-field">
                <label htmlFor="hasMinute">
                  ¿Tiene minuta? <span className="required">*</span>
                </label>
                <select
                  id="hasMinute"
                  value={
                    documentDraft.hasMinute === null
                      ? ''
                      : documentDraft.hasMinute
                        ? 'yes'
                        : 'no'
                  }
                  disabled={Boolean(editingDocument)}
                  onChange={(event) =>
                    setDocumentDraft({
                      ...documentDraft,
                      hasMinute: event.target.value === 'yes',
                    })
                  }
                  required
                >
                  <option value="" disabled>Selecciona una opción</option>
                  <option value="yes">Sí</option>
                  <option value="no">No</option>
                </select>
                {documentDraft.hasMinute && (
                  <small className="field-note">
                    El correlativo de minuta se asignará al guardar.
                  </small>
                )}
              </div>
            )}
            {!editingDocument && (
              <div className="form-field">
                <label htmlFor="documentStatus">Estado <span className="required">*</span></label>
                <select
                  id="documentStatus"
                  value={documentDraft.status}
                  onChange={(event) =>
                    setDocumentDraft({
                      ...documentDraft,
                      status: event.currentTarget.value as DocumentStatus,
                    })
                  }
                  required
                >
                  {documentStatuses.map((status) => <option key={status}>{status}</option>)}
                </select>
              </div>
            )}
            <div className="form-field">
              <label htmlFor="act">Acto <span className="required">*</span></label>
              {documentDraft.documentType === 'EP' ? (
                <ActPicker
                  value={documentDraft.act}
                  code={documentDraft.actCode}
                  acts={notarialActs}
                  onChange={(act, actCode) =>
                    setDocumentDraft({ ...documentDraft, act, actCode })
                  }
                />
              ) : (
                <input
                  id="act"
                  value={documentDraft.act}
                  onChange={(event) =>
                    setDocumentDraft({
                      ...documentDraft,
                      act: event.target.value,
                      actCode: '',
                    })
                  }
                  placeholder="Ej. Compraventa"
                  required
                />
              )}
            </div>
            <div className="form-field form-full">
              <label htmlFor="buyer">Adquiriente <span className="required">*</span></label>
              <input
                id="buyer"
                value={documentDraft.buyer}
                onChange={(event) => setDocumentDraft({ ...documentDraft, buyer: event.target.value })}
                placeholder="Nombre completo o razón social"
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="responsible">Responsable <span className="required">*</span></label>
              <input
                id="responsible"
                value={documentDraft.responsible}
                onChange={(event) => setDocumentDraft({ ...documentDraft, responsible: event.target.value })}
                placeholder="Abogado responsable"
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="phone">N.º de celular <span className="required">*</span></label>
              <input
                id="phone"
                type="tel"
                value={documentDraft.phone}
                onChange={(event) => setDocumentDraft({ ...documentDraft, phone: event.target.value })}
                placeholder="999 123 456"
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="documentFaces">¿Cuántas caras necesita? <span className="required">*</span></label>
              <input
                id="documentFaces"
                type="number"
                min={1}
                max={2000}
                value={documentDraft.requestedFaces}
                onChange={(event) =>
                  setDocumentDraft({
                    ...documentDraft,
                    requestedFaces: Number(event.target.value),
                  })
                }
                required
              />
            </div>
            <div className="form-field form-full">
              <label htmlFor="documentObservations">Observaciones <span className="optional">(opcional)</span></label>
              <textarea
                id="documentObservations"
                rows={3}
                maxLength={2000}
                value={documentDraft.observations}
                onChange={(event) =>
                  setDocumentDraft({ ...documentDraft, observations: event.target.value })
                }
                placeholder="Escribe alguna observación sobre la escritura"
              />
            </div>
            <div className="allocation-preview form-full">
              <div className="allocation-preview-icon"><Stamp size={18} /></div>
              <div>
                <strong>Vista previa de fojas</strong>
                {registrationPreview &&
                registrationPreview.missingFaces === 0 &&
                registrationPreview.faces.length > 0 ? (
                  <div className="folio-range-preview">
                    <span>
                      <small>FOJA INICIAL</small>
                      <strong>{folioLabel(registrationPreview.faces[0])}</strong>
                      <em>Colegio {collegeFolioLabel(registrationPreview.faces[0])}</em>
                    </span>
                    <ArrowRight size={15} />
                    <span>
                      <small>FOJA FINAL</small>
                      <strong>{folioLabel(registrationPreview.faces[registrationPreview.faces.length - 1])}</strong>
                      <em>Colegio {collegeFolioLabel(registrationPreview.faces[registrationPreview.faces.length - 1])}</em>
                    </span>
                  </div>
                ) : (
                  <span className="preview-shortage">
                    {documentDraft.requestedFaces < 1
                      ? 'Ingresa una cantidad de caras mayor que cero.'
                      : `No hay suficiente papel ${documentDraft.documentType}. Faltan ${registrationPreview?.missingFaces ?? documentDraft.requestedFaces} caras.`}
                  </span>
                )}
                <small className="field-note">
                  La reserva definitiva ocurre al confirmar. Si otro usuario registra antes, esta vista previa se actualizará.
                </small>
              </div>
            </div>
            <div className="modal-actions form-full">
              <button type="button" className="button button-quiet" onClick={() => setDocumentModal(false)}>Cancelar</button>
              <button
                type="submit"
                className="button button-primary"
                disabled={
                  busy ||
                  Boolean(
                    registrationPreview &&
                      (registrationPreview.missingFaces > 0 ||
                        documentDraft.requestedFaces < 1),
                  )
                }
              >
                {editingDocument ? 'Revisar cambios' : 'Revisar datos'}
                {!busy && <ArrowRight size={16} />}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmationDocument && (
        <Modal
          title={editingDocument ? 'Confirma los cambios' : 'Confirma la escritura'}
          subtitle={
            confirmationDocument.documentType === 'EP' && !editingDocument
              ? 'El número EP y las fojas se asignarán al confirmar. La vista previa puede actualizarse si otro usuario confirma antes.'
              : 'Revisa que los datos estén correctos. El papel se reservará al confirmar.'
          }
          onClose={() => setConfirmationDocument(null)}
        >
          <div className="review-document">
            <div className="review-document-heading">
              <span className={`type-badge type-${confirmationDocument.documentType.toLowerCase()}`}>
                {confirmationDocument.documentType}
              </span>
              <div>
                <strong>
                  {confirmationDocument.documentType === 'EP' && !editingDocument
                    ? 'Número asignado al confirmar'
                    : `N.º ${confirmationDocument.documentNumber}`}
                </strong>
                <span>{documentTypeNames[confirmationDocument.documentType]}</span>
              </div>
            </div>
            <div className="detail-grid review-detail-grid">
              <DetailItem
                label="N.º de minuta"
                value={
                  confirmationDocument.documentType === 'EP' &&
                  !editingDocument
                    ? confirmationDocument.hasMinute
                      ? 'Se asignará al confirmar'
                      : 'No tiene minuta'
                    : confirmationDocument.minuteNumber || '—'
                }
              />
              <DetailItem label="Estado" value={confirmationDocument.status} />
              <DetailItem
                label="Acto"
                value={
                  confirmationDocument.actCode
                    ? `${confirmationDocument.actCode} — ${confirmationDocument.act}`
                    : confirmationDocument.act
                }
              />
              <DetailItem label="Adquiriente" value={confirmationDocument.buyer} />
              <DetailItem label="Responsable" value={confirmationDocument.responsible} />
              <DetailItem label="N.º de celular" value={confirmationDocument.phone} />
              <DetailItem label="Caras solicitadas" value={String(confirmationDocument.requestedFaces)} />
              <DetailItem
                label="Observaciones"
                value={confirmationDocument.observations || '—'}
                multiline
              />
            </div>
          </div>
          <div className="review-fojas">
            <small className="review-fojas-note">
              Vista previa; las caras y vueltas se reservan al confirmar.
            </small>
            {confirmationPreview &&
            confirmationPreview.missingFaces === 0 &&
            confirmationPreview.faces.length > 0 ? (
              <div className="review-fojas-range">
                <div>
                  <span>FOJA INICIAL</span>
                  <strong>{folioLabel(confirmationPreview.faces[0])}</strong>
                  <small>Colegio {collegeFolioLabel(confirmationPreview.faces[0])}</small>
                </div>
                <ArrowRight size={16} />
                <div>
                  <span>FOJA FINAL</span>
                  <strong>{folioLabel(confirmationPreview.faces[confirmationPreview.faces.length - 1])}</strong>
                  <small>Colegio {collegeFolioLabel(confirmationPreview.faces[confirmationPreview.faces.length - 1])}</small>
                </div>
              </div>
            ) : (
              <span className="preview-shortage">
                No hay suficiente papel {confirmationDocument.documentType}. Faltan {confirmationPreview?.missingFaces ?? confirmationDocument.requestedFaces} caras.
              </span>
            )}
          </div>
          <div className="modal-actions detail-actions">
            <button
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => {
                setConfirmationDocument(null)
                setDocumentModal(true)
              }}
            >
              Volver a corregir
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={
                busy ||
                !confirmationPreview ||
                confirmationPreview.missingFaces > 0 ||
                confirmationDocument.requestedFaces < 1
              }
              onClick={() => void saveDocument()}
            >
              {busy ? 'Guardando…' : editingDocument ? 'Confirmar cambios' : 'Sí, registrar escritura'}
              {!busy && <Check size={16} />}
            </button>
          </div>
        </Modal>
      )}

      {registrationReceipt && (
        <Modal
          title="Registro confirmado"
          subtitle="Estos son los correlativos y las caras que quedaron efectivamente reservados."
          onClose={() => setRegistrationReceipt(null)}
        >
          <div className="registration-receipt">
            <div className="detail-grid receipt-detail-grid">
              <DetailItem
                label={registrationReceipt.documentType === 'EP' ? 'N.º de escritura' : 'N.º de documento'}
                value={registrationReceipt.documentNumber}
              />
              {registrationReceipt.documentType === 'EP' && (
                <DetailItem
                  label="N.º de minuta"
                  value={registrationReceipt.minuteNumber || 'No tiene minuta'}
                />
              )}
              <DetailItem
                label="Acto"
                value={
                  registrationReceipt.actCode
                    ? `${registrationReceipt.actCode} — ${registrationReceipt.act}`
                    : registrationReceipt.act
                }
              />
              <DetailItem label="Estado" value={registrationReceipt.status} />
              <DetailItem label="Abogado responsable" value={registrationReceipt.responsible} />
              <DetailItem label="Adquiriente" value={registrationReceipt.buyer} />
            </div>
            <section className="receipt-faces">
              <div className="receipt-faces-heading">
                <strong>Papel reservado</strong>
                <span>{registrationReceipt.paperFaces.length} caras</span>
              </div>
              <div className="receipt-face-list">
                {registrationReceipt.paperFaces.map((face) => (
                  <div className="receipt-face" key={face.id}>
                    <span>{String(face.order).padStart(2, '0')}</span>
                    <strong>{formatPaperFace(face)}</strong>
                    <small>
                      Colegio {face.collegeNumber} · Privado {formatPrivateNumber(face.privateNumber, face.privateWidth)}
                    </small>
                  </div>
                ))}
              </div>
            </section>
          </div>
          <div className="modal-actions detail-actions">
            <button
              type="button"
              className="button button-primary"
              onClick={() => setRegistrationReceipt(null)}
            >
              Listo <Check size={16} />
            </button>
          </div>
        </Modal>
      )}

      {completionDocument && (
        <Modal
          title={completionDocument.paperFaces.length ? 'Actualizar seguimiento' : 'Completar y asignar papel'}
          subtitle="La reserva se confirma de forma segura para evitar asignaciones duplicadas."
          onClose={() => setCompletionDocument(null)}
        >
          <div className="selected-document">
            <span className={`type-badge type-${completionDocument.documentType.toLowerCase()}`}>
              {completionDocument.documentType}
            </span>
            <div>
              <strong>{completionDocument.documentNumber} · {completionDocument.act}</strong>
              <span>{completionDocument.buyer}</span>
            </div>
          </div>
          <form className="form-grid" onSubmit={saveCompletion}>
            <div className="form-field">
              <label htmlFor="faces">Caras requeridas <span className="required">*</span></label>
              <input
                id="faces"
                type="number"
                min={1}
                max={2000}
                value={completionDraft.requestedFaces}
                disabled={completionDocument.paperFaces.length > 0}
                onChange={(event) => setCompletionDraft({ ...completionDraft, requestedFaces: Number(event.target.value) })}
                required
              />
              {completionDocument.paperFaces.length > 0 && (
                <small className="field-note">La cantidad queda fija después de reservar el papel.</small>
              )}
            </div>
            <div className="form-field">
              <label htmlFor="requestNumber">N.º de solicitud</label>
              <input
                id="requestNumber"
                value={completionDraft.requestNumber}
                onChange={(event) => setCompletionDraft({ ...completionDraft, requestNumber: event.target.value })}
                placeholder="Ej. SOL-2026-0841"
              />
            </div>
            <div className="form-field">
              <label htmlFor="status">Estado</label>
              <select
                id="status"
                value={completionDraft.status}
                onChange={(event) => setCompletionDraft({ ...completionDraft, status: event.target.value as DocumentStatus })}
              >
                {!documentStatuses.some((status) => status === completionDraft.status) && (
                  <option value={completionDraft.status}>{completionDraft.status}</option>
                )}
                {documentStatuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="ticket">Ticket de pago (IRPE)</label>
              <input
                id="ticket"
                value={completionDraft.irpeTicket}
                onChange={(event) => setCompletionDraft({ ...completionDraft, irpeTicket: event.target.value })}
                placeholder="Ej. IRPE-004812"
              />
            </div>
            <div className="form-field form-full">
              <label htmlFor="followupObservations">Observaciones <span className="optional">(opcional)</span></label>
              <textarea
                id="followupObservations"
                rows={3}
                maxLength={2000}
                value={completionDraft.observations}
                onChange={(event) =>
                  setCompletionDraft({
                    ...completionDraft,
                    observations: event.target.value,
                  })
                }
                placeholder="Agrega o actualiza una observación"
              />
            </div>
            {!completionDocument.paperFaces.length && (
              <div className="allocation-preview form-full">
                <div className="allocation-preview-icon"><Stamp size={18} /></div>
                <div>
                  <strong>Caras que se asignarán</strong>
                  {completionPreview &&
                  completionPreview.missingFaces === 0 &&
                  completionPreview.faces.length > 0 ? (
                    <>
                      <span>
                        {completionPreview.faces.length} {completionPreview.faces.length === 1 ? 'cara' : 'caras'} · {formatPaperFace(completionPreview.faces[0])}
                        {completionPreview.faces.length > 1 && ` hasta ${formatPaperFace(completionPreview.faces[completionPreview.faces.length - 1])}`}
                      </span>
                      <div className="preview-number-list">
                        {completionPreview.faces.slice(0, 6).map((face) => (
                          <span key={face.id}>
                            {face.collegeNumber} {face.side.toLowerCase()}
                            <small>{formatPrivateNumber(face.privateNumber, face.privateWidth)}</small>
                          </span>
                        ))}
                        {completionPreview.faces.length > 6 && (
                          <span className="preview-more">+{completionPreview.faces.length - 6} más</span>
                        )}
                      </div>
                      <small className="field-note">Vista previa; la reserva queda confirmada al guardar.</small>
                    </>
                  ) : (
                    <span className="preview-shortage">
                      {completionDraft.requestedFaces < 1
                        ? 'Ingresa al menos una cara para ver la asignación.'
                        : `Inventario ${completionDocument.documentType} insuficiente. Faltan ${completionPreview?.missingFaces ?? completionDraft.requestedFaces} caras.`}
                    </span>
                  )}
                </div>
              </div>
            )}
            <div className="modal-actions form-full">
              <button type="button" className="button button-quiet" onClick={() => setCompletionDocument(null)}>Cancelar</button>
              <button
                type="submit"
                className="button button-primary"
                disabled={
                  busy ||
                  (completionPreview !== null &&
                    (completionPreview.missingFaces > 0 ||
                      completionDraft.requestedFaces < 1))
                }
              >
                {busy ? 'Asignando…' : completionDocument.paperFaces.length ? 'Guardar seguimiento' : 'Confirmar asignación'}
                {!busy && <ArrowRight size={16} />}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {batchModal && (
        <Modal
          title="Agregar lote de papel"
          subtitle="Registra los rangos del Colegio y de numeración privada."
          onClose={() => setBatchModal(false)}
        >
          <form className="form-grid" onSubmit={saveBatch}>
            <div className="form-field">
              <label htmlFor="batchType">Detalle / tipo de papel <span className="required">*</span></label>
              <select
                id="batchType"
                value={batchDraft.documentType}
                onChange={(event) => setBatchDraft({ ...batchDraft, documentType: event.target.value as DocumentType })}
              >
                {Object.entries(documentTypeNames).map(([type, label]) => (
                  <option value={type} key={type}>{type} — {label}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="series">Serie <span className="required">*</span></label>
              <input id="series" value={batchDraft.series} onChange={(event) => setBatchDraft({ ...batchDraft, series: event.target.value.toUpperCase() })} placeholder="B-GR27" required />
            </div>
            <div className="form-field">
              <label htmlFor="collegeStart">Colegio — desde <span className="required">*</span></label>
              <input id="collegeStart" type="number" min={1} value={batchDraft.collegeStart} onChange={(event) => setBatchDraft({ ...batchDraft, collegeStart: event.target.value })} placeholder="6151151" required />
            </div>
            <div className="form-field">
              <label htmlFor="collegeEnd">Colegio — hasta <span className="required">*</span></label>
              <input id="collegeEnd" type="number" min={1} value={batchDraft.collegeEnd} onChange={(event) => setBatchDraft({ ...batchDraft, collegeEnd: event.target.value })} placeholder="6151200" required />
            </div>
            <div className="form-field">
              <label htmlFor="privateStart">Numeración — desde <span className="required">*</span></label>
              <input id="privateStart" inputMode="numeric" pattern="[0-9]+" value={batchDraft.privateStart} onChange={(event) => setBatchDraft({ ...batchDraft, privateStart: event.target.value })} placeholder="017701" required />
            </div>
            <div className="form-field">
              <label htmlFor="privateEnd">Numeración — hasta <span className="required">*</span></label>
              <input id="privateEnd" inputMode="numeric" pattern="[0-9]+" value={batchDraft.privateEnd} onChange={(event) => setBatchDraft({ ...batchDraft, privateEnd: event.target.value })} placeholder="017750" required />
            </div>
            <div className="form-field">
              <label htmlFor="batchResponsible">Responsable <span className="required">*</span></label>
              <input id="batchResponsible" value={batchDraft.responsible} onChange={(event) => setBatchDraft({ ...batchDraft, responsible: event.target.value })} placeholder="Nombre del responsable" required />
            </div>
            <div className="form-field">
              <label htmlFor="receivedOn">Fecha de recepción <span className="required">*</span></label>
              <input id="receivedOn" type="date" value={batchDraft.receivedOn} onChange={(event) => setBatchDraft({ ...batchDraft, receivedOn: event.target.value })} required />
            </div>
            <div className="modal-actions form-full">
              <button type="button" className="button button-quiet" onClick={() => setBatchModal(false)}>Cancelar</button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? 'Guardando…' : 'Agregar al inventario'}
                {!busy && <Plus size={16} />}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {detailDocument && (
        <Modal
          title={`${detailDocument.documentType} ${detailDocument.documentNumber}`}
          subtitle={`${documentTypeNames[detailDocument.documentType]} · Registrada ${relativeLabel(detailDocument.createdAt).toLowerCase()}`}
          onClose={() => setDetailDocument(null)}
        >
          <div className="detail-summary">
            <div className="detail-person">
              <div className="buyer-avatar">{detailDocument.buyer.slice(0, 1).toUpperCase()}</div>
              <div><strong>{detailDocument.buyer}</strong><span>Adquiriente</span></div>
              <span className={`status-pill status-${statusClass(detailDocument.status)}`}>{detailDocument.status}</span>
            </div>
            <div className="detail-grid">
              <DetailItem
                label="Acto"
                value={
                  detailDocument.actCode
                    ? `${detailDocument.actCode} — ${detailDocument.act}`
                    : detailDocument.act
                }
              />
              <DetailItem label="N.º de minuta" value={detailDocument.minuteNumber || '—'} />
              <DetailItem label="Responsable" value={detailDocument.responsible} />
              <DetailItem label="Celular" value={detailDocument.phone} />
              <DetailItem label="N.º de solicitud" value={detailDocument.requestNumber || 'Pendiente'} />
              <DetailItem label="Ticket IRPE" value={detailDocument.irpeTicket || 'Pendiente'} />
              <DetailItem
                label="Observaciones"
                value={detailDocument.observations || '—'}
                multiline
              />
            </div>
          </div>
          <div className="faces-heading">
            <div><strong>Caras de papel asignadas</strong><span>{detailDocument.paperFaces.length ? `${detailDocument.paperFaces.length} caras` : 'Sin asignación'}</span></div>
          </div>
          {detailDocument.paperFaces.length ? (
            <div className="face-list">
              {detailDocument.paperFaces.map((face) => (
                <div className="face-chip" key={face.id}>
                  <span>{String(face.order).padStart(2, '0')}</span>
                  <div><strong>{formatPaperFace(face)}</strong><small>Privado {formatPrivateNumber(face.privateNumber, face.privateWidth)}</small></div>
                  <Check size={15} />
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-allocation">
              <Clock3 size={18} />
              <span>La escritura todavía no tiene papel asignado.</span>
            </div>
          )}
          <div className="modal-actions detail-actions">
            <button type="button" className="button button-quiet" onClick={() => setDetailDocument(null)}>Cerrar</button>
            {!detailDocument.paperFaces.length && (
              <button type="button" className="button button-outline" onClick={() => startEditDocument(detailDocument)}>Editar datos</button>
            )}
            <button type="button" className="button button-primary" onClick={() => startCompletion(detailDocument)}>
              {detailDocument.paperFaces.length ? 'Actualizar seguimiento' : 'Completar solicitud'}
              <ArrowRight size={16} />
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function AccessScreen({ message }: { message: string }) {
  return (
    <main className="auth-screen">
      <section className="auth-card" aria-live="polite">
        <div className="brand-mark"><Stamp size={21} strokeWidth={2.2} /></div>
        <div className="eyebrow">NOTARIAFLOW</div>
        <h1>{message}</h1>
      </section>
    </main>
  )
}

function SignInScreen({
  configured,
  busy,
  error,
  onSignIn,
}: {
  configured: boolean
  busy: boolean
  error: string | null
  onSignIn: (email: string, password: string) => void
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSignIn(email.trim(), password)
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="brand-mark"><Stamp size={21} strokeWidth={2.2} /></div>
        <div className="eyebrow">GESTIÓN NOTARIAL</div>
        <h1>Iniciar sesión</h1>
        <p>Ingresa con la cuenta autorizada para consultar los registros.</p>
        {!configured ? (
          <div className="auth-message" role="alert">
            Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para habilitar el acceso.
          </div>
        ) : (
          <form className="auth-form" onSubmit={submit}>
            <label>
              Correo electrónico
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label>
              Contraseña
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            {error && <div className="auth-message" role="alert">{error}</div>}
            <button type="submit" className="button button-primary" disabled={busy}>
              {busy ? 'Validando…' : 'Entrar'}
              {!busy && <ArrowRight size={16} />}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}

interface DocumentsProps {
  documents: NotarialDocument[]
  totalDocuments: number
  inProgressCount: number
  pendingCount: number
  completedCount: number
  liquidatedCount: number
  struckCount: number
  search: string
  typeFilter: 'Todos' | DocumentType
  statusFilter: 'Todos' | DocumentStatus
  loading: boolean
  onSearch: (value: string) => void
  onTypeFilter: (value: 'Todos' | DocumentType) => void
  onStatusFilter: (value: 'Todos' | DocumentStatus) => void
  onNewDocument: () => void
  onOpenDocument: (document: NotarialDocument) => void
  historyRecords: HistoricalRecord[]
  historyLoading: boolean
  historyImporting: boolean
  historyExporting: boolean
  onImportHistory: (file: File, section: HistoricalSection) => void
  onExportHistory: () => void
}

function DocumentsView({
  documents,
  totalDocuments,
  inProgressCount,
  pendingCount,
  completedCount,
  liquidatedCount,
  struckCount,
  search,
  typeFilter,
  statusFilter,
  loading,
  onSearch,
  onTypeFilter,
  onStatusFilter,
  onNewDocument,
  onOpenDocument,
  historyRecords,
  historyLoading,
  historyImporting,
  historyExporting,
  onImportHistory,
  onExportHistory,
}: DocumentsProps) {
  const counts = [
    { label: 'TOTAL DE ESCRITURAS', value: totalDocuments, icon: FileText, iconClass: 'stat-lavender' },
    { label: 'ENVIADO', value: inProgressCount, icon: Clock3, iconClass: 'stat-blue' },
    { label: 'INSCRITO', value: completedCount, icon: FileCheck2, iconClass: 'stat-green' },
    { label: 'OBSERVADO', value: pendingCount, icon: ClipboardList, iconClass: 'stat-amber' },
    { label: 'LIQUIDADO', value: liquidatedCount, icon: Check, iconClass: 'stat-green' },
    { label: 'TACHADO', value: struckCount, icon: X, iconClass: 'stat-slate' },
  ]

  return (
    <>
      <section className="welcome-row">
        <div>
          <div className="eyebrow">{todayLabel()}</div>
          <h1>Buenos días, Administrador <span>✦</span></h1>
        </div>
        <button className="button button-primary" onClick={onNewDocument}><Plus size={17} /> Registrar escritura</button>
      </section>
      <section className="stats-grid document-count-grid" aria-label="Estado de escrituras">
        {counts.map(({ label, value, icon: Icon, iconClass }) => (
          <article className="document-count-card" key={label}>
            <span className={`document-count-icon ${iconClass}`} aria-hidden="true">
              <Icon size={18} strokeWidth={1.8} />
            </span>
            <div className="document-count-copy">
              <span>{label}</span>
              <strong>{String(value).padStart(2, '0')}</strong>
            </div>
          </article>
        ))}
      </section>
      <section className="panel documents-panel">
        <div className="document-toolbar">
          <div className="toolbar-search"><Search size={17} /><input placeholder="Buscar por N.º, acto, adquiriente o celular..." value={search} onChange={(event) => onSearch(event.target.value)} /></div>
          <div className="filter-control"><Filter size={15} /><select value={typeFilter} onChange={(event) => onTypeFilter(event.target.value as 'Todos' | DocumentType)}><option value="Todos">Todos los tipos</option><option value="EP">EP</option><option value="NC">NC</option><option value="TV">TV</option></select></div>
          <div className="filter-control"><select value={statusFilter} onChange={(event) => onStatusFilter(event.target.value as 'Todos' | DocumentStatus)}><option value="Todos">Todos los estados</option>{documentStatuses.map((status) => <option key={status}>{status}</option>)}{legacyDocumentStatuses.map((status) => <option key={status}>{status}</option>)}</select><ChevronDown size={14} /></div>
        </div>
        {loading ? <div className="loading-state">Cargando escrituras...</div> : (
          <div className="table-scroll">
            <table className="data-table document-list-table">
              <thead><tr><th>N.º EP / MINUTA</th><th>ACTO</th><th>ADQUIRIENTE</th><th>ABOGADO RESPONSABLE</th><th>FOJA INICIAL</th><th>FOJA FINAL</th><th>N.º DE SOLICITUD</th><th>ESTADO</th><th>N.º DE CELULAR</th><th>TICKET DE PAGO (IRPE)</th></tr></thead>
              <tbody>
                {documents.map((doc) => (
                  <tr key={doc.id} onClick={() => onOpenDocument(doc)} className="clickable-row">
                    <td><div className="document-cell"><span className={`type-badge type-${doc.documentType.toLowerCase()}`}>{doc.documentType}</span><div><strong>{doc.documentNumber}</strong><small>{doc.minuteNumber ? `MIN ${doc.minuteNumber}` : 'Sin minuta'}</small></div></div></td>
                    <td className="table-plain-cell">
                      {doc.actCode ? `${doc.actCode} — ${doc.act}` : doc.act || '—'}
                    </td>
                    <td className="buyer-cell">{doc.buyer || '—'}</td>
                    <td className="table-plain-cell">{doc.responsible || '—'}</td>
                    <td><FolioCell face={doc.paperFaces[0]} /></td>
                    <td><FolioCell face={doc.paperFaces[doc.paperFaces.length - 1]} /></td>
                    <td className="table-plain-cell">{doc.requestNumber || '—'}</td>
                    <td><span className={`status-pill status-${statusClass(doc.status)}`}>{doc.status}</span></td>
                    <td className="table-plain-cell">{doc.phone || '—'}</td>
                    <td className="table-plain-cell">{doc.irpeTicket || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!documents.length && <div className="empty-state">No encontramos documentos con esos filtros.</div>}
          </div>
        )}
        <div className="table-footer"><span>Documentos: <strong>{documents.length}</strong></span><span>Selecciona una fila para ver o actualizar sus datos.</span></div>
      </section>
      <HistoricalTable
        section="documents"
        records={historyRecords}
        loading={historyLoading}
        importing={historyImporting}
        exporting={historyExporting}
        onImport={onImportHistory}
        onExport={onExportHistory}
      />
    </>
  )
}

function FolioCell({ face }: { face: PaperFace | undefined }) {
  if (!face) return <span className="not-assigned">—</span>
  return (
    <span className="folio-cell">
      <strong>{folioLabel(face)}</strong>
      <small>Colegio {collegeFolioLabel(face)}</small>
    </span>
  )
}

function InventoryView({
  batches,
  loading,
  onAddBatch,
  historyRecords,
  historyImporting,
  historyExporting,
  onImportHistory,
  onExportHistory,
}: {
  batches: PaperBatch[]
  loading: boolean
  onAddBatch: () => void
  historyRecords: HistoricalRecord[]
  historyImporting: boolean
  historyExporting: boolean
  onImportHistory: (file: File, section: HistoricalSection) => void
  onExportHistory: () => void
}) {
  const summaries: { type: DocumentType | null; label: string; color: string }[] = [
    { type: null, label: 'Total general', color: 'summary-indigo' },
    { type: 'EP', label: 'Escritura pública (EP)', color: 'summary-blue' },
    { type: 'NC', label: 'No contencioso (NC)', color: 'summary-teal' },
    { type: 'TV', label: 'Transferencia vehicular (TV)', color: 'summary-amber' },
  ]

  return (
    <>
      <section className="page-heading">
        <div><div className="eyebrow">INVENTARIO</div><h1>Papel notarial</h1><p>Consulta cuánto papel del Colegio queda disponible.</p></div>
        <button className="button button-primary" onClick={onAddBatch}><Plus size={17} /> Registrar lote</button>
      </section>
      {!loading && (
        <section className="inventory-summary" aria-label="Papel restante del Colegio de Notarios">
          {summaries.map(({ type, label, color }) => {
            const typeBatches = type
              ? batches.filter((batch) => batch.documentType === type)
              : batches
            const { availableFaces: faces, availableSheets: sheets, usedPercent } =
              summarizeInventory(typeBatches)
            const Icon = type === null ? Stamp : FileText
            return (
              <article className="summary-card" key={type ?? 'total'}>
                <span className={`summary-icon ${color}`}><Icon size={17} /></span>
                <div>
                  <small>{label}</small>
                  <strong>{sheets} {sheets === 1 ? 'hoja disponible' : 'hojas disponibles'}</strong>
                  <span className="summary-faces">({faces} {faces === 1 ? 'cara disponible' : 'caras disponibles'})</span>
                  <div
                    className="summary-progress"
                    role="progressbar"
                    aria-label={`Papel usado: ${label}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(usedPercent)}
                  >
                    <span style={{ width: `${usedPercent}%` }} />
                  </div>
                  <small className="summary-progress-label">{Math.round(usedPercent)}% usado</small>
                </div>
              </article>
            )
          })}
        </section>
      )}
      {!loading && <StockWarnings batches={batches} />}
      <section className="panel inventory-table-panel">
        {loading ? <div className="loading-state">Cargando papel notarial...</div> : batches.length ? (
          <div className="table-scroll">
            <table className="data-table simple-inventory-table">
              <thead>
                <tr>
                  <th>SERIE</th>
                  <th>DESDE</th>
                  <th>HASTA</th>
                  <th>NUMERACIÓN</th>
                  <th>DETALLE</th>
                  <th>RESPONSABLE</th>
                  <th>FECHA</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.id}>
                    <td>{batch.series || '—'}</td>
                    <td>{String(batch.collegeStart)}</td>
                    <td>{String(batch.collegeEnd)}</td>
                    <td>{formatPrivateNumber(batch.privateStart, batch.privateWidth)}–{formatPrivateNumber(batch.privateEnd, batch.privateWidth)}</td>
                    <td><span className={`type-badge type-${batch.documentType.toLowerCase()}`}>{batch.documentType}</span></td>
                    <td>{batch.responsible}</td>
                    <td>{dateLabel(batch.receivedOn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty-state">Todavía no hay lotes. Usa “Registrar lote” para agregar el papel recibido.</div>}
      </section>
      <HistoricalTable
        section="paper"
        records={historyRecords}
        loading={loading}
        importing={historyImporting}
        exporting={historyExporting}
        onImport={onImportHistory}
        onExport={onExportHistory}
      />
    </>
  )
}

function DetailItem({
  label,
  value,
  multiline = false,
}: {
  label: string
  value: string
  multiline?: boolean
}) {
  return (
    <div className={`detail-item${multiline ? ' detail-item-multiline' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string
  subtitle: string
  onClose: () => void
  children: React.ReactNode
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-header">
          <div><h2 id="modal-title">{title}</h2><p>{subtitle}</p></div>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={19} /></button>
        </div>
        <div className="modal-content">{children}</div>
      </section>
    </div>
  )
}

export default App
