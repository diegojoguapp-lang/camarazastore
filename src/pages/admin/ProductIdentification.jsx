import { useState } from 'react'
import { Barcode } from 'lucide-react'
import { internalBarcode } from '../../lib/barcode'
import { supabase } from '../../lib/supabase'
import { imageFallback } from '../../lib/utils'

export function BarcodeField({ value, onChange }) {
  return <div><label>Código de barras<input type="text" value={value} maxLength={80} autoComplete="off"
    autoCapitalize="none" spellCheck={false} placeholder="Escaneá o escribí el código"
    onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
    onChange={event => onChange(event.target.value)}/></label>
    {!value && <button type="button" className="draft-link" onClick={() => onChange(internalBarcode())}><Barcode size={15}/> Generar código interno</button>}
  </div>
}

export function ProductCategories({ categories, ids, onChange }) {
  const [open, setOpen] = useState(false)
  const names = ids.map(id => categories.find(category => category.id === id)?.name).filter(Boolean)
  return <div className="draft-categories">
    <button type="button" className="draft-category-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <strong>Categorías de la tienda</strong><span>{names.join(', ') || 'Elegir categorías'}</span>
    </button>
    {open && <fieldset className="draft-category-options" aria-label="Categorías de la tienda">
      {categories.filter(c => c.is_active || ids.includes(c.id)).map(category => {
        const parent = categories.find(c => c.id === category.parent_id)
        return <label key={category.id}><input type="checkbox" checked={ids.includes(category.id)}
          onChange={event => onChange(event.target.checked ? [...ids, category.id] : ids.filter(id => id !== category.id))}/>
          <span>{parent && parent.name + ' / '}{category.name}{!category.is_active && ' (inactiva)'}</span></label>
      })}
      {!categories.some(c => c.is_active || ids.includes(c.id)) && <small>No hay categorías disponibles.</small>}
    </fieldset>}
  </div>
}

export function CatalogIdentification({ row, hidden, categories, onSaved, onReload }) {
  const [code, setCode] = useState('')
  const [ids, setIds] = useState(row.category_ids)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const changed = ids.length !== row.category_ids.length || ids.some(id => !row.category_ids.includes(id))
  const reload = async () => {
    setBusy(true)
    try {
      const fresh = await onReload(row)
      if (fresh) { setIds(fresh.category_ids); setStale(false); setError('') }
    } catch (reason) { setError(reason.message) }
    finally { setBusy(false) }
  }
  const save = async () => {
    setBusy(true)
    setError('')
    const barcode = code.trim()
    try {
      const { error: reason } = await supabase.rpc('admin_complete_catalog_identification', {
        p_id: row.id, p_barcode: barcode || null, p_category_ids: changed ? ids : null,
        p_expected_categories: changed ? row.category_ids : null
      })
      if (reason) throw reason
      onSaved(row, barcode, ids)
    } catch (reason) {
      setError(reason.code === '23505' ? 'Ese código ya está asignado a otro producto.' : reason.message)
      if (/Actualizá la lista/i.test(reason.message)) setStale(true)
    } finally { setBusy(false) }
  }
  return <article className="draft-item draft-inspector draft-catalog-item" hidden={hidden} aria-label={row.name}>
    <header className="draft-identity"><div><p>{row.sku || row.model}</p><h2>{row.name}</h2></div></header>
    <div className="draft-media"><img src={row.image_url || '/placeholder.svg'} alt={row.name} onError={imageFallback}/></div>
    <fieldset className="draft-catalog-fields" disabled={busy || stale}>
      <BarcodeField value={code} onChange={value => { setCode(value); setError('') }}/>
      <ProductCategories categories={categories} ids={ids} onChange={setIds}/>
    </fieldset>
    <footer><span className="draft-error" role="alert">{error}</span>
      {stale && <button type="button" className="secondary-button" disabled={busy} onClick={reload}>Actualizar lista</button>}
      <button type="button" className="primary-button" disabled={busy || stale || (!code.trim() && !changed)} onClick={save}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
    </footer>
  </article>
}
