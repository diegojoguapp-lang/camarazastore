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

function draftValues(row) {
  const values = { barcode: row.barcode || '' }
  for (const [key] of prices) values[key] = row[key] == null ? null : Number(row[key])
  for (const [key] of channels) values[key] = row[key]
  return values
}

function DraftRow({ row, hidden, onSaved }) {
  const [values, setValues] = useState(() => draftValues(row))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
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
    } finally { setBusy(false) }
  }

  return <article className="draft-item" aria-label={row.name} hidden={hidden}>
    <header>
      <img src={row.image_url || '/placeholder.svg'} alt={row.name} onError={imageFallback} loading="lazy"/>
      <div><h2>{row.name}</h2><p>{row.sku} · {row.opening_stock} {row.opening_stock === 1 ? 'unidad' : 'unidades'}</p></div>
    </header>
    {row.description && <p className="draft-description">{row.description}</p>}
    <fieldset disabled={busy} className="draft-fields"><legend>Precios en guaraníes</legend>
      <div className="draft-prices">{prices.map(([key, label]) => <label key={key}>{label}
        <input type="text" inputMode="numeric" maxLength={18}
          value={values[key] == null ? '' : format.format(values[key])}
          placeholder={key === 'suggested_price' ? 'Usar minorista' : 'Pendiente'}
          onChange={event => {
            const digits = event.target.value.replace(/\D/g, '')
            if (digits.length <= 12) set(key, digits ? Number(digits) : null)
          }}/>
      </label>)}</div>
      <div className="draft-settings">
        <div><label>Código de barras<input value={values.barcode} maxLength={80} autoComplete="off" placeholder="Escaneá o escribí el código"
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
          onChange={event => set('barcode', event.target.value)}/></label>
          {!values.barcode && <button type="button" className="draft-link" onClick={() => set('barcode', internalBarcode())}><Barcode size={15}/> Generar código interno</button>}
        </div>
        <fieldset className="draft-channels"><legend>Canales de publicación</legend>
          {channels.map(([key,label]) => <label key={key}><input type="checkbox" checked={values[key]} onChange={event => set(key,event.target.checked)}/>{label}</label>)}
        </fieldset>
      </div>
    </fieldset>
    <footer>
      <span aria-live="polite" className={error ? 'draft-error' : ''}>{error || notice}</span>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => save(false)}>Guardar avances</button>
      <button type="button" className="primary-button" disabled={busy} onClick={() => save(true)}>Publicar</button>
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
  const visibleIds = new Set(rows.filter(row => matchesWords([row.name,row.sku,row.barcode].join(' '),query)).map(row => row.id))
  return <div className="admin-page ax-page draft-page">
    <Link className="draft-link" to="/admin/productos"><ArrowLeft size={15}/> Productos</Link>
    <AdminPageHeader title="Productos sin terminar" description="Al publicar, el stock inicial pasa al inventario y la ficha aparece en los canales elegidos." actions={<button type="button" className="primary-button" onClick={() => setCreating(v => !v)} aria-expanded={creating}><Plus size={16}/> Nuevo borrador</button>}/>
    {creating && <DraftForm onCancel={() => setCreating(false)} onCreated={row => {
      setRows(previous => [row,...previous]); setCreating(false); setQuery(''); setNotice('Borrador guardado.')
    }}/>}
    {error && <p role="alert" className="error-box">{error}</p>}
    <div className="draft-toolbar"><label><Search size={16}/><input type="search" value={query} placeholder="Buscar por nombre o código" aria-label="Buscar borrador" onChange={event => setQuery(event.target.value)}/></label>
    {!loading && <span>{rows.length} {rows.length === 1 ? 'pendiente' : 'pendientes'}</span>}</div>
    {notice && <p role="status">{notice}</p>}
    {loading ? <p>Cargando productos…</p> : !visibleIds.size && !error ? <p>{query ? 'Sin coincidencias.' : 'No hay productos pendientes.'}</p> : null}
    {rows.map(row => <DraftRow key={row.id} row={row} hidden={!visibleIds.has(row.id)} onSaved={saved}/>)}
  </div>
}
