import { useMemo, useState, type ChangeEvent } from 'react'
import { ChevronLeft, ChevronRight, Download, Search, Upload } from 'lucide-react'
import type { HistoricalRecord, HistoricalSection } from './domain'
import { isPaperTitleRecord, normalizeHistoricalHeader } from './historicalUtils'

interface HistoricalTableProps {
  section: HistoricalSection
  records: HistoricalRecord[]
  loading: boolean
  importing: boolean
  exporting: boolean
  onImport: (file: File, section: HistoricalSection) => void
  onExport: () => void
}

const pageSize = 50
const paperHeaders = new Set([
  'SERIE',
  'DESDE',
  'HASTA',
  'NUMERACION',
  'DETALLE',
  'RESPONSABLE',
  'FECHA',
])

function cellLabel(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return value.slice(0, 10)
  }
  return String(value)
}

export function HistoricalTable({
  section,
  records,
  loading,
  importing,
  exporting,
  onImport,
  onExport,
}: HistoricalTableProps) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const title = section === 'documents' ? 'Historial de escrituras' : 'Historial de papel notarial'
  const displayRecords = useMemo(
    () => section === 'paper'
      ? records.filter((record) => !isPaperTitleRecord(record))
      : records,
    [records, section],
  )

  const filteredRecords = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('es')
    if (!needle) return displayRecords
    return displayRecords.filter((record) =>
      record.rowValues
        .map(cellLabel)
        .some((value) => value.toLocaleLowerCase('es').includes(needle)),
    )
  }, [displayRecords, search])

  const columns = useMemo(
    () => [...new Set(displayRecords.flatMap((record) => record.columnHeaders))]
      .filter((column) =>
        section !== 'paper' || paperHeaders.has(normalizeHistoricalHeader(column)),
      ),
    [displayRecords, section],
  )
  const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize))
  const visiblePage = Math.min(page, pageCount - 1)
  const visibleRecords = filteredRecords.slice(
    visiblePage * pageSize,
    (visiblePage + 1) * pageSize,
  )

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    const sectionLabel = section === 'documents' ? 'escrituras' : 'papel notarial'
    const confirmed = window.confirm(
      `Importar "${file.name}" reemplazará todo el historial actual de ${sectionLabel}. ¿Deseas continuar?`,
    )
    if (confirmed) onImport(file, section)
  }

  return (
    <section className="panel historical-panel">
      <div className="historical-heading">
        <div>
          <div className="eyebrow">CONSULTA · SOLO HISTÓRICO</div>
          <h2>{title}</h2>
          <p>
            Se conservan las filas antiguas tal como aparecen en el Excel. No se
            incluyen en los registros operativos ni asignan papel.
          </p>
        </div>
        <div className="historical-actions">
          <button
            type="button"
            className="button button-outline"
            disabled={exporting || importing || loading}
            onClick={onExport}
          >
            <Download size={15} />
            {exporting ? 'Exportando…' : 'Exportar Excel'}
          </button>
          <label className={`button button-outline historical-import${importing || exporting ? ' is-disabled' : ''}`}>
            <Upload size={15} />
            {importing ? 'Importando…' : 'Importar Excel'}
            <input
              type="file"
              accept=".xlsx"
              aria-label={`Importar Excel a ${title}`}
              disabled={importing || exporting}
              onChange={chooseFile}
            />
          </label>
        </div>
      </div>

      <div className="historical-toolbar">
        <div className="toolbar-search">
          <Search size={16} />
          <input
            aria-label={`Buscar en ${title}`}
            placeholder="Buscar en el historial…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(0)
            }}
          />
        </div>
        <span>{filteredRecords.length.toLocaleString('es-PE')} filas</span>
      </div>

      {loading ? (
        <div className="loading-state">Cargando historial…</div>
      ) : filteredRecords.length ? (
        <>
          <div className="table-scroll historical-table-scroll">
            <table className="data-table historical-data-table">
              <thead>
                <tr>
                  {columns.map((column) => <th key={column}>{column}</th>)}
                </tr>
              </thead>
              <tbody>
                {visibleRecords.map((record) => (
                  <tr key={record.id}>
                    {columns.map((column) => {
                      const index = record.columnHeaders.indexOf(column)
                      return (
                        <td key={`${record.id}-${column}`}>
                          {index < 0 ? '—' : cellLabel(record.rowValues[index])}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="historical-footer">
            <span>
              Página {visiblePage + 1} de {pageCount}
            </span>
            <div>
              <button
                type="button"
                className="icon-button"
                aria-label="Página anterior del historial"
                disabled={visiblePage === 0}
                onClick={() => setPage(visiblePage - 1)}
              >
                <ChevronLeft size={17} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Página siguiente del historial"
                disabled={visiblePage + 1 >= pageCount}
                onClick={() => setPage(visiblePage + 1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="empty-state">
          {displayRecords.length
            ? 'No encontramos filas históricas con esa búsqueda.'
            : 'Aún no hay historial importado. Selecciona el Excel correspondiente para cargarlo.'}
        </div>
      )}
    </section>
  )
}
