import { useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { uploadImage } from '../../lib/api'
import { slugify } from '../../lib/utils'

export function DraftForm({ onCreated, onCancel }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef({ id: crypto.randomUUID() })
  const submit = async event => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const name = fields.get('title').trim(), sku = fields.get('sku').trim()
    const file = fields.get('photo')
    setBusy(true)
    setError('')
    try {
      if (!name || !sku) throw new Error('Ingresá el título y el código de producto.')
      if (file.size && (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)) throw new Error('Elegí una foto JPG, PNG o WebP de hasta 5 MB.')
      const slug = slugify(name + ' ' + sku)
      if (!slug) throw new Error('Ingresá un título o código válido.')
      const entry = request.current
      const fileKey = file.size ? [file.name,file.size,file.lastModified].join('/') : ''
      if (fileKey && entry.fileKey !== fileKey) {
        entry.url = await uploadImage(file, 'main')
        entry.fileKey = fileKey
      }
      const { data, error: reason } = await supabase.from('product_drafts').insert({
        id: entry.id, name, sku, slug, description: fields.get('description').trim(),
        opening_stock: Number(fields.get('stock')), image_url: fileKey ? entry.url : null
      }).select().single()
      if (reason) {
        if (reason.code !== '23505') throw reason
        const existing = await supabase.from('product_drafts').select('*').eq('id',entry.id).maybeSingle()
        if (existing.data) { onCreated(existing.data); return }
        throw new Error('Ya existe un borrador con ese código.')
      }
      onCreated(data)
    } catch (reason) { setError(reason.message) }
    finally { setBusy(false) }
  }
  return <form className="draft-item draft-new" onSubmit={submit}>
    <h2>Nuevo borrador</h2>
    <fieldset disabled={busy}>
      <div className="draft-prices"><label>Título del producto<input name="title" required autoFocus/></label>
        <label>Código de producto (SKU)<input name="sku" required/></label>
        <label>Stock inicial<input name="stock" type="number" min="0" max="2147483647" step="1" defaultValue="0" required/></label></div>
      <label>Descripción<textarea name="description" rows="2"/></label>
      <label>Foto del producto<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"/></label>
    </fieldset>
    <footer><span role="alert" className="draft-error">{error}</span><button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancelar</button>
      <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : 'Guardar borrador'}</button></footer>
  </form>
}
