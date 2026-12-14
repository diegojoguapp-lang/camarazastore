import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, History, Minus, Plus, RefreshCw, ScanBarcode, Search, X } from 'lucide-react'
import { countHistory, loadCount, newRound, recordCount } from '../../lib/quickCount'
import { matchesWords } from '../../lib/recordSearch'
import { imageFallback } from '../../lib/utils'
import { CountScanner } from './CountScanner'
import './quickCount.css'

const max = 2147483647
const units = n => n + (n === 1 ? ' unidad' : ' unidades')
const date = new Intl.DateTimeFormat('es-PY', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Asuncion' })
const tag = row => [row.sku || row.barcode, row.supplier, row.draft && 'Sin terminar'].filter(Boolean).join(' · ')
const exact = (row, query) => [row.barcode, row.sku].some(value => value && value.toLowerCase() === query.toLowerCase())

function CountDialog({ label, onClose, busy, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const node = ref.current
    node.showModal()
    node.querySelector('input')?.focus()
    return () => node.close()
  }, [])
  return <dialog ref={ref} className="count-dialog" aria-label={label}
    onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
    <button className="count-close" type="button" disabled={busy} onClick={onClose} aria-label="Cerrar"><X size={19}/></button>
    {children}
  </dialog>
}

function HistoryList({ row }) {
  const [history, setHistory] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    countHistory(row).then(rows => { if (live) setHistory(rows) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [row])
  return <div className="count-history">
    {failed ? <p role="alert">No se pudo consultar el historial.</p>
      : !history ? <p>Cargando…</p> : history.length === 0 ? <p>Sin conteos anteriores.</p>
      : history.map((entry, i) => <div key={i}><span>{date.format(new Date(entry.created_at))}</span>
        <strong>{entry.stock_before} → {entry.stock_after}</strong></div>)}
    {!row.draft && <Link to={'/admin/inventario/' + row.id}>Ver todos los movimientos</Link>}
  </div>
}

function CountEntry({ row, mark, round, onClose, onSave, reload }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [showHistory, setHistory] = useState(false)
  const request = useRef(null)
  const inFlight = useRef(false)
  const n = Number(value)
  const numberValid = /^\d+$/.test(value) && n <= max
  const problem = !value ? '' : !numberValid ? 'Ingresá un número entero desde 0.'
    : n < row.reserved ? 'El total debe incluir las ' + units(row.reserved) + ' reservadas.' : ''
  const valid = numberValid && !problem
  const change = next => { setValue(next); setError('') }

  async function save(e) {
    e.preventDefault()
    if (!valid || inFlight.current || conflict) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      if (request.current?.total !== n) request.current = { total: n, id: crypto.randomUUID() }
      const data = await recordCount(row, n, round, request.current.id)
      onSave(row, data)
    } catch (reason) {
      const stale = reason.code === 'PT409'
      setConflict(stale)
      setError(stale ? reason.message : 'No se confirmó el guardado. Revisá la conexión y reintentá.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return <CountDialog label="Contar unidades" onClose={onClose} busy={busy}>
    <form onSubmit={save}>
      <div className="count-identity">
        <img src={row.image || '/placeholder.svg'} alt="" onError={imageFallback}/>
        <div><small>{tag(row)}</small><h2>{row.name}</h2></div>
      </div>
      <div className="count-stock">
        <span>{row.draft ? 'Stock inicial' : 'Stock físico'} <strong>{row.stock}</strong></span>
        {!row.draft && <span>Reservado <strong>{row.reserved}</strong></span>}
      </div>
      {mark && <p className="count-previous">Ya contado · {units(mark.total)} · {date.format(new Date(mark.time))}</p>}
      <label htmlFor="count-total">¿Cuántas unidades hay en total?</label>
      <div className="count-step">
        <button type="button" aria-label="Restar una unidad" disabled={busy || conflict || !numberValid || n === 0} onClick={() => change(String(n - 1))}><Minus/></button>
        <input id="count-total" inputMode="numeric" enterKeyHint="done" autoComplete="off" placeholder="—"
          disabled={busy || conflict} value={value} onChange={e => change(e.target.value)}
          aria-invalid={!!problem} aria-describedby="count-preview"/>
        <button type="button" aria-label="Sumar una unidad" disabled={busy || conflict || (value !== '' && !numberValid) || n >= max} onClick={() => change(String(n + 1))}><Plus/></button>
      </div>
      <div aria-live="polite" id="count-preview" className={problem ? 'count-error' : ''}>
        {problem || (valid ? (row.draft ? 'Stock inicial' : 'Total físico') + ' · ' + row.stock + ' → ' + n +
          (row.draft ? ' · Sigue sin publicar' : ' · Disponible ' + (n - row.reserved))
          : row.draft ? 'Se guarda sin publicar el producto.' : 'Incluí las unidades reservadas. Si se agotó, escribí 0.')}
      </div>
      {error && <p role="alert" className="count-error">{error}</p>}
      {conflict ? <button className="primary-button" type="button" onClick={() => reload(row)}>Recargar ficha</button>
        : <button className="primary-button" disabled={busy || !valid} type="submit">
          <Check size={19}/>{busy ? 'Guardando…' : 'Guardar y seguir'}</button>}
      <button type="button" className="count-history-btn" disabled={busy} aria-expanded={showHistory} onClick={() => setHistory(s => !s)}>
        <History size={16}/> Historial de conteos</button>
      {showHistory && <HistoryList row={row}/>}
    </form>
  </CountDialog>
}

export function QuickCount() {
  const [params] = useSearchParams()
  const [state, setState] = useState(null)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState(params.get('proveedor') || '')
  const [kind, setKind] = useState(params.get('tipo') === 'borradores' ? 'draft' : '')
  const [filter, setFilter] = useState('all')
  const [selected, select] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [restart, setRestart] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const reopen = useRef(null)
  const search = useRef(null)
  const rows = state?.items
  const marks = state?.marks

  useEffect(() => {
    let live = true
    loadCount().then(data => {
      if (!live) return
      setState(data)
      if (reopen.current) {
        const fresh = data.items.find(row => row.id === reopen.current)
        if (fresh) select(fresh)
        else setNotice('La ficha ya no está en esta lista. Volvé a buscar el producto.')
        reopen.current = null
      }
    }).catch(() => { if (live) setFailure('No se pudo cargar el inventario. Revisá tu conexión.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [refresh])
  function reload(row) {
    select(null)
    reopen.current = row?.id || null
    setFailure('')
    setNotice('')
    setLoading(true)
    setRefresh(k => k + 1)
  }
  const base = useMemo(() => (rows || []).filter(row =>
    (!provider || row.supplierId === provider) && (!kind || row.draft === (kind === 'draft'))),
  [rows, provider, kind])
  const counted = base.filter(row => marks[row.id]).length
  const visible = useMemo(() => {
    const term = query.trim()
    const matches = base.filter(row => (filter === 'all' || (filter === 'counted') === !!marks[row.id]) &&
      matchesWords(row.search, term))
    if (term) matches.sort((a, b) => Number(exact(b, term)) - Number(exact(a, term)))
    else if (filter === 'counted') matches.sort((a, b) => marks[b.id].time.localeCompare(marks[a.id].time))
    return matches
  }, [base, filter, marks, query])

  const closeScan = useCallback(() => setScanning(false), [])
  const scan = useCallback(raw => {
    const code = raw.trim()
    const hits = rows.filter(row => exact(row, code) ||
      (/^\d{12}$/.test(code) && row.barcode === '0' + code) ||
      (/^0\d{12}$/.test(code) && row.barcode === code.slice(1)))
    setScanning(false)
    if (hits.length === 1) {
      setNotice('')
      select(hits[0])
    } else {
      setFilter('all')
      setKind('')
      setProvider('')
      setQuery(code)
      setNotice(hits.length ? 'Varios productos coinciden. Elegí el correcto.' : 'Código sin coincidencia exacta. Buscá por nombre.')
    }
  }, [rows])
  function saved(row, data) {
    setState(prev => ({
      ...prev,
      items: prev.items.map(p => p.id === row.id ? { ...p, stock: data.stock, reserved: data.reserved, revision: data.revision } : p),
      marks: { ...prev.marks, [row.id]: { total: data.stock, time: data.created_at } }
    }))
    setNotice('Guardado · ' + row.name + ' · ' + units(data.stock))
    select(null)
    setQuery('')
    if (filter === 'counted') setFilter('all')
    if (query) {
      window.scrollTo(0, 0)
      search.current?.focus({ preventScroll: true })
    }
  }

  return <div className="admin-page ax-page cam-workspace quick-count">
    <div className="count-top">
      <Link to="/admin/inventario"><ArrowLeft size={16}/> Inventario</Link>
      {state && !loading && !failure && <button type="button" disabled={!Object.keys(marks).length} onClick={() => setRestart(true)}>
        <RefreshCw size={15}/> Nuevo conteo</button>}
    </div>
    <div className="count-title"><h1>Conteo rápido</h1>
      {!loading && !failure && <span>{counted} de {base.length} contados</span>}</div>
    {loading ? <p role="status">Cargando inventario…</p> : failure ? <p role="alert">{failure} <button type="button" className="secondary-button" onClick={() => reload()}>Reintentar</button></p> :
      <>
        <div className="count-search-row">
          <div className="count-search"><Search size={17} aria-hidden="true"/>
            <input ref={search} type="search" placeholder="Nombre o código" aria-label="Buscar por nombre o código"
              autoComplete="off" value={query} onChange={e => {setQuery(e.target.value); setNotice(''); window.scrollTo(0, 0)}}
              onKeyDown={e => {
                if (e.key !== 'Enter' || !query.trim()) return
                const hits = visible.filter(row => exact(row, query.trim()))
                if (hits.length === 1) select(hits[0])
                else if (visible.length === 1) select(visible[0])
              }}/>
          </div>
          <button className="primary-button" onClick={() => setScanning(true)} type="button"><ScanBarcode size={20}/> Escanear</button>
        </div>
        <div className="count-tools">
          <div className="count-filters">
            <select value={provider} aria-label="Proveedor" onChange={e => {setProvider(e.target.value); setNotice('')}}>
              <option value="">Proveedor</option>
              {state.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="none">Sin proveedor</option>
            </select>
            <select value={kind} aria-label="Tipo de producto" onChange={e => {setKind(e.target.value); setNotice('')}}>
              <option value="">Tipo de ficha</option><option value="product">Inventario</option><option value="draft">Sin terminar</option>
            </select>
          </div>
          <div className="cam-tabs" role="group" aria-label="Estado del conteo">
            {[['all','Todos'],['todo','Pendientes'],['counted','Contados']].map(([key, label]) =>
              <button type="button" key={key} aria-pressed={filter === key} onClick={() => {setFilter(key); setNotice('')}}>{label}</button>)}
          </div>
        </div>
        {notice && <p role="status" className="count-notice">{notice}</p>}
        {visible.length ? <div className="count-list">
          {visible.map(row => {
            const mark = marks[row.id]
            return <button className="count-row" type="button" key={row.id} onClick={() => select(row)}>
              <img src={row.image || '/placeholder.svg'} alt="" loading="lazy" decoding="async" onError={imageFallback}/>
              <span><strong>{row.name}</strong><small>{tag(row)}</small>
                {mark && mark.total !== row.stock && <small>Stock actual · {row.stock}</small>}</span>
              {mark ? <b><Check size={15}/> {mark.total} un.</b> : <em>Contar</em>}
            </button>
          })}
        </div> : <div className="count-empty">
          <p>{!query && filter === 'todo' && base.length ? 'Terminaste el conteo de esta lista.' : 'No hay productos para mostrar con estos filtros.'}</p>
          <button className="secondary-button" onClick={() => {setQuery('');setFilter('all');setProvider('');setKind('');setNotice('')}}>Ver todos</button>
        </div>}
      </>}
    {selected && <CountEntry row={selected} mark={marks[selected.id]} round={state.round} onClose={() => select(null)} onSave={saved} reload={reload}/>}
    {scanning && <CountDialog label="Escanear código" onClose={closeScan}><CountScanner onRead={scan} onClose={closeScan}/></CountDialog>}
    {restart && <CountDialog label="Nuevo conteo" onClose={() => setRestart(false)}>
      <div className="count-confirm"><h2>¿Iniciar otro conteo?</h2>
        <p>Todos los productos volverán a figurar como pendientes, incluso los de otros proveedores. Se conservan el stock y el historial.</p>
        <button className="primary-button" type="button" onClick={() => {
          setState({ ...state, round: newRound(state.user), marks: {} })
          setFilter('all'); setQuery(''); setNotice('Nuevo conteo iniciado.'); setRestart(false)
        }}>Iniciar nuevo conteo</button>
        <button className="secondary-button" type="button" onClick={() => setRestart(false)}>Volver</button>
      </div>
    </CountDialog>}
  </div>
}
