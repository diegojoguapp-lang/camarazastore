import { matchesWords } from '../lib/recordSearch'
import { Link } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { formatDatePy } from '../lib/dateUtils'
import { formatGs } from '../lib/utils'
import '../pages/admin/adminWorkspace.css'

export function AdminPageHeader({ eyebrow, title, description, actions }) {
  return (
    <header className="ax-page-header">
      <div>
        {eyebrow && <span>{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="ax-actions">{actions}</div>}
    </header>
  )
}

export function AdminMetric({ label, value, hint, featured = false }) {
  return (
    <article className={`ax-metric ${featured ? 'featured' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <p>{hint}</p>}
    </article>
  )
}

export function AdminStatusBadge({ children, tone = 'neutral' }) {
  return <span className={`ax-status tone-${tone}`}>{children}</span>
}

export function FilterToolbar({ children, actions }) {
  return (
    <div className="ax-toolbar">
      <div>{children}</div>
      {actions && <div className="ax-toolbar-actions">{actions}</div>}
    </div>
  )
}

export function AdminDataTable({ columns, rows: sourceRows, loading, empty, getKey, searchLabel, searchText }) {
  const [expanded, setExpanded] = useState(null)
  const [query, setQuery] = useState('')
  const rows = searchText && query ? sourceRows.filter(row => matchesWords(searchText(row),query)) : sourceRows
  const wide = columns.length > 4
  return (
    <div className="ax-table-wrap cz-data-wrap">
      {searchText && <label className="ax-search-field table-search">{searchLabel}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
      {loading && <div className="ax-table-loading">Cargando...</div>}
      {!loading && !!rows.length && (
        <table className="ax-table cz-data-table">
          <thead>
            <tr>{columns.map((column) => <th scope="col" className={column.align === 'right' ? 'right' : ''} key={column.key}>{column.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const key = getKey ? getKey(row) : row.id || index
              return <tr key={key} className={expanded === key ? 'cz-row-expanded' : ''}>
                {columns.map((column, i) => <td data-label={typeof column.label === 'string' ? column.label : undefined}
                  data-secondary={wide && i >= 3 && !['actions','action','acciones'].includes(column.key) ? 'true' : undefined}
                  className={column.align === 'right' ? 'right' : ''} key={column.key}>
                  {column.render ? column.render(row) : row[column.key]}
                </td>)}
                {wide && <td className="cz-table-toggle"><button type="button" aria-expanded={expanded === key}
                  onClick={() => setExpanded(expanded === key ? null : key)}>
                  {expanded === key ? 'Ver menos' : 'Ver más'} <ChevronDown size={14} /></button></td>}
              </tr>
            })}
          </tbody>
        </table>
      )}
      {!loading && !rows.length && <div className="ax-empty">{query ? 'Sin coincidencias.' : empty || 'Sin resultados.'}</div>}
    </div>
  )
}

export function RowActions({ children }) {
  return <div className="ax-row-actions">{children}</div>
}

export function MoneyCell({ value }) {
  return <span className="ax-money">{formatGs(value)}</span>
}

export function DateCell({ value }) {
  return <span>{formatDatePy(value)}</span>
}

function DialogSurface({ title, className, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} aria-label={title} className={className} onCancel={event => {
    event.preventDefault()
    onClose?.()
  }}>{children}</dialog>
}

export function Drawer({ open, title, children, onClose }) {
  if (!open) return null
  return (
    <DialogSurface className="ax-drawer-backdrop" title={title} onClose={onClose}>
      <section className="ax-drawer">
        <header>
          <h2>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar">Cerrar</button>
        </header>
        {children}
      </section>
    </DialogSurface>
  )
}

export function AdminModal({ open, title, children, footer, onClose, size = 'md' }) {
  if (!open) return null
  return (
    <DialogSurface className="ax-modal-backdrop" title={title} onClose={onClose}>
      <section className={`ax-admin-modal ax-admin-modal-${size}`}>
        <header>
          <h2>{title}</h2>
          {onClose && <button type="button" onClick={onClose} aria-label="Cerrar">Cerrar</button>}
        </header>
        <div className="ax-admin-modal-body">{children}</div>
        {footer && <footer className="ax-admin-modal-footer">{footer}</footer>}
      </section>
    </DialogSurface>
  )
}

export function StickySummary({ title, items, children }) {
  return (
    <aside className="ax-sticky-summary">
      <h2>{title}</h2>
      <div className="ax-summary-list">
        {items.map((item) => (
          <div key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </div>
        ))}
      </div>
      {children}
    </aside>
  )
}

export function InlineLink({ to, children }) {
  return <Link className="ax-inline-link" to={to}>{children}</Link>
}
