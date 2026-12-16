import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Save, Trash2 } from 'lucide-react'
import { AdminPageHeader, StickySummary } from '../../components/AdminUX'
import { getInventoryProducts, getSuppliers } from '../../lib/adminInventoryApi'
import { savePurchase } from '../../lib/adminPurchasesApi'
import { findProducts } from '../../lib/catalogSearch'
import { formatGs, imageFallback } from '../../lib/utils'


export function PurchaseForm({onSaved,initialPurchase}={}) {
  const [query,search] = useState('')
  const navigate = useNavigate()
  const [products, setProducts] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [form, setForm] = useState(()=>({ supplier_id:'', purchase_date:new Date().toLocaleDateString('sv-SE',{timeZone:'America/Asuncion'}),notes:'',items:[], ...initialPurchase }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    Promise.all([getInventoryProducts(), getSuppliers({ includeInactive: true })])
      .then(([productRows, supplierRows]) => { setProducts(productRows); setSuppliers(supplierRows) })
      .catch((err) => setError(err.message || 'No se pudo cargar el formulario.'))
  }, [])

  const total = useMemo(() => form.items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_cost || 0), 0), [form.items])
  const units = useMemo(() => form.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0), [form.items])

  const matches = query.trim()?findProducts(products,query).slice(0,8):[]
  const addProduct = (productId) => {
    const product = products.find((item) => item.id === productId)
    if (!product) return
    search('')
    setForm((prev) => ({
      ...prev,
      items: prev.items.some(i=>i.product_id===productId)?prev.items.map(i=>i.product_id===productId?{...i,quantity:Number(i.quantity)+1}:i):[...prev.items, { product_id: product.id, name: product.name, quantity: 1, unit_cost: Number(product.cost_price || 0) }]
    }))
  }

  const updateItem = (index, field, value) => {
    setForm((prev) => ({ ...prev, items: prev.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item) }))
  }

  const submit = async (event) => {
    event.preventDefault()
    try {
      setSaving(true)
      setError('')
      const id = await savePurchase(form)
      if(onSaved){onSaved(id);return}
      navigate(`/admin/compras/${id}`)
    } catch (err) {
      setError(err.message || 'No se pudo guardar la compra.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="admin-page ax-page">
      {!onSaved&&!initialPurchase&&<AdminPageHeader eyebrow="Compras" title="Nueva compra" description="Revisá el borrador antes de ingresar el stock." actions={<Link className="secondary-button" to="/admin/compras"><ArrowLeft size={16} /> Volver</Link>} />}
      {error && <div className="error-box">{error}</div>}
      <form className="ax-sale-form mc-purchase-form" onSubmit={submit}>
        <div className="ax-form-main">
          <section className="form-section">
            <h2>Datos de la compra</h2><p>El stock se suma cuando confirmás la recepción.</p>
            <div className="form-grid">
              <label>Proveedor<select value={form.supplier_id} onChange={(e) => setForm((p) => ({ ...p, supplier_id: e.target.value }))}><option value="">Sin proveedor</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
              <label>Fecha<input required type="date" value={form.purchase_date} onChange={(e) => setForm((p) => ({ ...p, purchase_date: e.target.value }))} /></label>
              <label>Notas<input value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} /></label>
            </div>
          </section>
          <section className="form-section">
            <h2>Productos</h2>
            <label>Buscar producto
              <input placeholder="Nombre, modelo o código de barras" value={query} onChange={e=>search(e.target.value)}
                onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(matches.length===1)addProduct(matches[0].id)}}}/>
            </label>
            {query.trim()&&<div className="mc-matches">{matches.length?matches.map(p=><button key={p.id} className="mc-item" type="button" onClick={()=>addProduct(p.id)}>
              <img alt="" src={p.main_image_url||'/placeholder.svg'} onError={imageFallback}/><span>{p.name}<small>{p.admin_details.sku} · {formatGs(p.cost_price||0)}</small></span>
            </button>):<p>Sin coincidencias.</p>}</div>}
            <div className="ax-sale-items-list">
              {form.items.map((item, index) => (
                <div className="ax-sale-item-row" key={`${item.product_id}-${index}`}>
                  <strong>{item.name}</strong>
                  <label>Cant.<input required type="number" min="1" value={item.quantity} onChange={(e) => updateItem(index, 'quantity', e.target.value)} /></label>
                  <label>Costo unitario<input required type="number" min="0" value={item.unit_cost} onChange={(e) => updateItem(index, 'unit_cost', e.target.value)} /></label>
                  <span>{formatGs(Number(item.quantity || 0) * Number(item.unit_cost || 0))}</span>
                  <button aria-label={"Quitar "+item.name} className="icon-button" type="button" onClick={() => setForm((p) => ({ ...p, items: p.items.filter((_, itemIndex) => itemIndex !== index) }))}><Trash2 size={16} /></button>
                </div>
              ))}
            </div>
          </section>
        </div>
        <StickySummary title="Resumen" items={[{ label: 'Productos', value: form.items.length }, { label: 'Unidades', value: units }, { label: 'Total', value: formatGs(total) }]}>
          <button className="primary-button big" type="submit" disabled={saving || !form.items.length}><Save size={18} /> {saving ? 'Guardando...' : 'Guardar borrador'}</button>
        </StickySummary>
      </form>
    </div>
  )
}
