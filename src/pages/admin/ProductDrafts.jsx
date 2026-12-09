import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Barcode, Plus, Search } from 'lucide-react'
import { AdminPageHeader } from '../../components/AdminUX'
import { DraftForm } from './ProductDraftForm'
import { allPages, matchesWords } from '../../lib/recordSearch'
import { supabase } from '../../lib/supabase'
import { internalBarcode } from '../../lib/barcode'
import { imageFallback } from '../../lib/utils'
import './productDrafts.css'

const prices = [
  ['cost_price', 'Costo de compra'], ['trade_price', 'Mayorista'], ['reseller_base', 'Base de reventa'],
  ['retail_price', 'Minorista'], ['suggested_price', 'Sugerido de reventa']
]
const channels = [['retail', 'Tienda minorista'], ['trade', 'Mayoristas'], ['resale', 'Revendedores']]
const format = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 })
const stockActions = [['add', 'Agregar'], ['remove', 'Quitar'], ['set', 'Corregir total']]
const maxStock = 2147483647

function units(count) {
  return format.format(count) + (count === 1 ? ' unidad' : ' unidades')
}

function StockAdjustment({ mode, stock, busy, onApply, onCancel }) {
  const [quantity, setQuantity] = useState(mode === 'set' ? String(stock) : '1')
  const amount = Number(quantity)
  const next = mode === 'set' ? amount : stock + (mode === 'add' ? amount : -amount)
  const validAmount = /^\d+$/.test(quantity) && Number.isSafeInteger(amount)
  let hint = ''
  if (!validAmount || (mode !== 'set' && amount === 0)) hint = 'Ingresá una cantidad entera' + (mode === 'set' ? ' de cero o más.' : ' mayor que cero.')
  else if (next < 0) hint = 'Solo podés quitar hasta ' + units(stock) + '.'
  else if (next > maxStock) hint = 'El total supera el máximo de ' + units(maxStock) + '.'
  const label = { add: 'Unidades a agregar', remove: 'Unidades a quitar', set: 'Nuevo total contado' }[mode]
  return <form className="draft-stock-editor" onSubmit={event => {
    event.preventDefault()
    if (!busy && !hint && next !== stock) onApply(next)
  }}>
    <label>{label}<input type="text" inputMode="numeric" autoComplete="off" autoFocus value={quantity}
      disabled={busy} aria-invalid={Boolean(hint)} onFocus={event => event.target.select()} onChange={event => setQuantity(event.target.value)}/></label>
    <p aria-live="polite">{hint || (next === 1 ? 'Quedará ' : 'Quedarán ') + units(next) + '.'}</p>
    <button className="secondary-button" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>
    <button className="primary-button" type="submit" disabled={busy || Boolean(hint) || next === stock}>Aplicar ajuste</button>
  </form>
}

function draftValues(row) {
  const values = { barcode: row.barcode || '' }
  for (const [key] of prices) values[key] = row[key] == null ? null : Number(row[key])
  for (const [key] of channels) values[key] = row[key]
  return values
}

function DraftRow({ row, hidden, onSaved, onMissing }) {
  const [values, setValues] = useState(() => draftValues(row))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [stockMode, setStockMode] = useState(null)
  const [stale, setStale] = useState(false)
  const set = (key, value) => {
    setError('')
    setNotice('')
    setValues(previous => ({ ...previous, [key]: value }))
  }
  const save = async publish => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { data, error: reason } = await supabase.rpc('admin_save_product_draft', {
        p_id: row.id, p_revision: row.revision, p_values: values, p_publish: publish
      })
      if (reason) throw reason
      onSaved(row, values, data)
      if (data > 0) setNotice('Avances guardados.')
    } catch (reason) {
      setError(reason.code === '23505' ? 'Ese código ya está asignado a otro producto.' : reason.message)
      if (/Actualizá la lista/i.test(reason.message)) setStale(true)
    } finally { setBusy(false) }
  }

  const applyStock = async next => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { data, error: reason } = await supabase.from('product_drafts')
        .update({ opening_stock: next, revision: row.revision + 1 })
        .eq('id', row.id).eq('revision', row.revision)
        .select('opening_stock,revision').maybeSingle()
      if (reason) throw reason
      if (!data) {
        setStale(true)
        setError('La ficha cambió. Volvé a cargarla para ver el stock vigente.')
        return
      }
      onSaved(row, { opening_stock: data.opening_stock }, data.revision)
      setStockMode(null)
      setNotice('Stock actualizado a ' + units(data.opening_stock) + '.')
    } catch (reason) { setError(reason.message) }
    finally { setBusy(false) }
  }

  const reload = async () => {
    setBusy(true)
    try {
      const { data, error: reason } = await supabase.from('product_drafts').select('*').eq('id', row.id).maybeSingle()
      if (reason) throw reason
      if (!data) { onMissing(row.id); return }
      onSaved(row, data, data.revision)
      setValues(draftValues(data))
      setStale(false)
      setStockMode(null)
      setError('')
      setNotice('Ficha actualizada.')
    } catch (reason) { setError(reason.message) }
    finally { setBusy(false) }
  }

  const savedValues = draftValues(row)
  const dirty = Object.keys(savedValues).some(key => values[key] !== savedValues[key])
  return <article className="draft-item draft-inspector" aria-label={row.name} hidden={hidden}>
    <header className="draft-identity"><div><p>{row.sku}</p><h2>{row.name}</h2></div></header>
    <section className="draft-stock" aria-label="Stock del borrador">
      <div className="draft-stock-bar">
        <div><span>Stock disponible</span><strong>{units(row.opening_stock)}</strong></div>
        <details className="draft-adjust" key={row.id}><summary>Ajustar stock</summary>
        <div className="draft-stock-actions">{stockActions.map(([mode,label]) =>
          <button className="secondary-button" key={mode} type="button" aria-pressed={stockMode === mode}
            disabled={busy || stale || (mode === 'remove' && !row.opening_stock) || (mode === 'add' && row.opening_stock === maxStock)}
            onClick={() => { setStockMode(mode); setError(''); setNotice('') }}>{label}</button>
        )}</div></details>
      </div>
      {stockMode && !stale && <StockAdjustment key={stockMode} mode={stockMode} stock={row.opening_stock} busy={busy}
        onCancel={() => setStockMode(null)} onApply={applyStock}/>}
    </section>
    <div className="draft-media"><img src={row.image_url || '/placeholder.svg'} alt={row.name} onError={imageFallback} loading="lazy"/>
      {row.description && <p className="draft-description">{row.description}</p>}</div>
    <fieldset disabled={busy || stale} className="draft-fields"><legend>Precios en guaraníes</legend>
      <div className="draft-prices">{prices.map(([key, label]) => <label key={key}>{label}
        <input type="text" inputMode="numeric" maxLength={18}
          value={values[key] == null ? '' : format.format(values[key])}
          placeholder={key === 'suggested_price' ? 'Usar minorista' : 'Pendiente'}
          onChange={event => {
            const digits = event.target.value.replace(/\D/g, '')
            if (digits.length <= 12) set(key, digits ? Number(digits) : null)
          }}/>
      </label>)}</div>
    </fieldset>
    <fieldset disabled={busy || stale} className="draft-settings" aria-label="Identificación y publicación">
        <div><label>Código de barras<input value={values.barcode} maxLength={80} autoComplete="off" placeholder="Escaneá o escribí el código"
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
          onChange={event => set('barcode', event.target.value)}/></label>
          {!values.barcode && <button type="button" className="draft-link" onClick={() => set('barcode', internalBarcode())}><Barcode size={15}/> Generar código interno</button>}
        </div>
        <fieldset className="draft-channels"><legend>Canales de publicación</legend>
          {channels.map(([key,label]) => <label key={key}><input type="checkbox" checked={values[key]} onChange={event => set(key,event.target.checked)}/>{label}</label>)}
        </fieldset>
    </fieldset>
    <footer>
      <span aria-live="polite" className={error ? 'draft-error' : ''}>{error || [notice, dirty && 'Cambios pendientes de guardar.'].filter(Boolean).join(' ')}</span>
      {stale && <button type="button" className="secondary-button" disabled={busy} onClick={reload}>Descartar cambios locales y recargar ficha</button>}
      <button type="button" className="secondary-button" disabled={busy || stale || Boolean(stockMode)} onClick={() => save(false)}>Guardar avances</button>
      <button type="button" className="primary-button" disabled={busy || stale || Boolean(stockMode)} onClick={() => save(true)}>Publicar</button>
    </footer>
  </article>
}

export function ProductDrafts() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let live = true
    async function load() {
      try {
        const data = await allPages(supabase.from('product_drafts').select('*').order('created_at', { ascending: false }).order('sku'))
        if (live) setRows(data)
      } catch (reason) { if (live) setError(reason.message) }
      finally { if (live) setLoading(false) }
    }
    load()
    return () => { live = false }
  }, [])
  const saved = (row, values, revision) => {
    if (revision === 0) {
      setRows(previous => previous.filter(p => p.id !== row.id))
      setNotice(row.name + ' se publicó en los canales elegidos.')
    } else {
      setRows(previous => previous.map(p => p.id === row.id ? { ...p, ...values, revision } : p))
    }
  }
  const [selectedId, setSelectedId] = useState(null)
  const visible = rows.filter(row => matchesWords([row.name,row.sku,row.barcode].join(' '),query))
  const active = visible.find(row => row.id === selectedId) ?? visible[0]
  return <div className="admin-page ax-page draft-page cam-workspace">
    <Link className="draft-link" to="/admin/productos"><ArrowLeft size={15}/> Productos</Link>
    <AdminPageHeader title="Productos sin terminar" actions={<>
      {!loading && !error && <span className="draft-count">{rows.length} {rows.length === 1 ? 'borrador' : 'borradores'} · {units(rows.reduce((sum,row) => sum + Number(row.opening_stock || 0), 0))}</span>}
      <button type="button" className="secondary-button" onClick={() => setCreating(v => !v)} aria-expanded={creating}><Plus size={16}/> Nuevo borrador</button></>}/>
    {creating && <DraftForm onCancel={() => setCreating(false)} onCreated={row => {
      setRows(previous => [row,...previous]); setSelectedId(row.id); setCreating(false); setQuery(''); setNotice('Borrador guardado.')
    }}/>}
    {error && <p role="alert" className="error-box">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="draft-desk"><aside className="draft-queue" aria-label="Borradores">
      <header><h2>Pendientes</h2><span>{visible.length}</span></header>
      <div className="draft-toolbar"><label><Search size={16}/><input type="search" value={query} placeholder="Nombre o código" aria-label="Buscar borrador" onChange={event => setQuery(event.target.value)}/></label></div>
      {!!visible.length && <label className="draft-mobile-choice">Producto
        <select value={active.id} onChange={event => setSelectedId(visible.find(row => String(row.id) === event.target.value)?.id)}>
          {visible.map(row => <option key={row.id} value={row.id}>{row.sku} · {row.name}</option>)}
        </select></label>}
      <div className="draft-queue-list">{visible.map(row => <button type="button" key={row.id} aria-current={active?.id === row.id ? 'true' : undefined} onClick={() => setSelectedId(row.id)}>
        <img src={row.image_url || '/placeholder.svg'} alt="" loading="lazy" onError={imageFallback}/>
        <span><strong>{row.name}</strong><small>{row.sku} · {units(row.opening_stock)}</small></span>
      </button>)}</div>
    </aside><div className="draft-sheet">
    {loading ? <p role="status">Cargando productos…</p> : !visible.length && !error ? <p>{query ? 'Sin coincidencias.' : 'No hay productos pendientes.'}</p> : null}
    {rows.map(row => <DraftRow key={row.id} row={row} hidden={row.id !== active?.id} onSaved={saved} onMissing={id => {
      setRows(previous => previous.filter(p => p.id !== id)); setNotice('La ficha ya no está en Productos sin terminar.')
    }}/>)}</div></div>
  </div>
}
