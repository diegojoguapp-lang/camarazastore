import { useEffect, useMemo, useState } from 'react'
import { seller } from '../../lib/storefront'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AdminPageHeader, MoneyCell, StickySummary } from '../../components/AdminUX'
import { createProduct, getProductById, updateProduct } from '../../lib/api'
import { createInventoryMovement, getProductAdminDetails, getSuppliers, saveProductAdminDetails, saveSupplier } from '../../lib/adminInventoryApi'
import { getAdminRetailCategories, getRetailProductCategoryIds, saveRetailProductCategories } from '../../lib/adminRetailApi'
import { calculateProfit, formatGs, imageFallback, slugify } from '../../lib/utils'
import { eanBars, internalBarcode, printBarcode } from '../../lib/barcode'
import { MAIN_IMAGE_CLEANUP_WARNING, MAIN_IMAGE_CONFLICT } from '../../lib/productMainImageCleanup'

const initial = {
  name: '', slug: '', brand: '', model: '', category: '',
  internal_status: 'active', public_stock_status: 'consultar_stock',
  publish_to_trade: false, trade_price: '', cost_price: 0, wholesale_price: 0, suggested_price: 0, stock_quantity: '',
  delivery_time: '24 horas', delivery_included: false, delivery_note: '',
  warranty: '48 horas por falla de fábrica', return_policy: '',
  long_description: '', whatsapp_status_text: '', marketplace_text: '',
  reseller_group_text: '', custom_whatsapp_message: '', drive_link: '', video_url: '', main_image_url: '',
  is_featured: false, sort_priority: 0,
  initial_stock: ''
}

const emptyFaq = { question: '', answer: '' }
const emptyAdminDetails = {
  sku: '',
  retail_price: '',
  reseller_commission_amount: 0,
  supplier_id: '',
  track_inventory: true,
  low_stock_threshold: 2,
  publish_to_retail: false,
  publish_to_resellers: true,
  inventory_hidden: false,
  retail_category_id: '',
  retail_featured: false,
  retail_compare_at_price: '',
  retail_sort_order: 0
}
const internalDetailsError = 'El producto se guardo correctamente, pero no se pudieron guardar los datos internos. Podes volver a intentarlo desde la edicion del producto.'
const stockMovementError = 'El producto se guardo, pero no se pudo registrar el stock. Reintenta el ajuste desde Inventario.'

function parseFaqs(value) {
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) && parsed.length ? parsed : [{ ...emptyFaq }]
  } catch {
    return [{ ...emptyFaq }]
  }
}

function onlyDigits(value) {
  return String(value || '').replace(/\D/g, '')
}

function PriceInput({ label, value, onChange, required }) {
  return (
    <label>{label}{required ? ' *' : ''}
      <input
        inputMode="numeric"
        value={value ? formatGs(value) : ''}
        onChange={(event) => onChange(Number(onlyDigits(event.target.value) || 0))}
        placeholder="0 Gs."
        required={required}
      />
    </label>
  )
}

function OptionalPriceInput({ label, value, onChange }) {
  return (
    <label>{label}
      <input
        inputMode="numeric"
        value={value === '' || value === null || value === undefined ? '' : formatGs(value)}
        onChange={(event) => {
          const digits = onlyDigits(event.target.value)
          onChange(digits ? Number(digits) : '')
        }}
        placeholder="Opcional"
      />
    </label>
  )
}

function statusFromProduct(product) {
  if (product.internal_status === 'hidden') return 'hidden'
  if (product.public_stock_status === 'agotado' || product.internal_status === 'sold_out') return 'sold_out'
  return 'active'
}

export function ProductForm({productId,onSaved}={}) {
  const {id:routeId}=useParams()
  const id=productId||routeId
  const editing = Boolean(id)
  const [gift, setGift] = useState(null)
  useEffect(()=>{
    let active=true
    setGift(null)
    if(id) seller('gift',{id}).then(result=>{if(active)setGift({value:result.gift})}).catch(()=>{})
    else setGift({value:false})
    return ()=>{active=false}
  },[id])
  const navigate = useNavigate()
  const [form, setForm] = useState(initial)
  const [savedBarcode, setSavedBarcode] = useState('')
  const [faqs, setFaqs] = useState([{ ...emptyFaq }])
  const [mainFile, setMainFile] = useState(null)
  const [loadedMainImage, setLoadedMainImage] = useState(null)
  const [mainPreview, setMainPreview] = useState('')
  const [galleryFiles, setGalleryFiles] = useState([])
  const [existingImages, setExistingImages] = useState([])
  const [deleteImages, setDeleteImages] = useState([])
  const [imageReplacements, setImageReplacements] = useState({})
  const [suppliers, setSuppliers] = useState([])
  const [retailCategories, setRetailCategories] = useState([])
  const [retailCategoryIds, setRetailCategoryIds] = useState([])
  const [adminDetails, setAdminDetails] = useState(emptyAdminDetails)
  const [supplierModalOpen, setSupplierModalOpen] = useState(false)
  const [supplierForm, setSupplierForm] = useState({ name: '', contact_name: '', phone: '', email: '', city: '' })
  const [stockAdjustValue, setStockAdjustValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    async function load() {
      try {
        const [supplierRows, categoryRows] = await Promise.all([getSuppliers(), getAdminRetailCategories()])
        setSuppliers(supplierRows)
        setRetailCategories(categoryRows)
        if (!editing) return
        const [data, details] = await Promise.all([
          getProductById(id),
          getProductAdminDetails(id)
        ])
        setLoadedMainImage(data.product.main_image_url)
        setSavedBarcode(data.product.barcode || '')
        setForm({
          ...initial,
          ...data.product,
          trade_price: data.product.trade_price ?? data.product.draft_trade_price ?? '',
          publish_to_trade: Number(data.product.trade_price) > 0,
          stock_quantity: data.product.stock_quantity ?? 0,
          reserved_stock_quantity: data.product.reserved_stock_quantity ?? 0,
          available_stock_quantity: data.product.available_stock_quantity ?? ((data.product.stock_quantity ?? 0) - (data.product.reserved_stock_quantity ?? 0))
        })
        setStockAdjustValue(String(data.product.stock_quantity ?? 0))
        setAdminDetails({
          ...emptyAdminDetails,
          ...details,
          retail_price: details.retail_price ?? '',
          reseller_commission_amount: details.reseller_commission_amount ?? 0,
          supplier_id: details.supplier_id || '',
          publish_to_retail: Boolean(details.publish_to_retail),
          publish_to_resellers: details.publish_to_resellers !== false,
          retail_category_id: details.retail_category_id || '',
          retail_featured: Boolean(details.retail_featured),
          retail_compare_at_price: details.retail_compare_at_price ?? '',
          retail_sort_order: details.retail_sort_order ?? 0
        })
        setRetailCategoryIds(await getRetailProductCategoryIds(id, details.retail_category_id))
        setFaqs(parseFaqs(data.product.reseller_group_text))
        setExistingImages(data.images || [])
      } catch (err) {
        setError(err.message)
      }
    }
    load()
  }, [id, editing])

  useEffect(() => {
    if (!mainFile) {
      setMainPreview('')
      return undefined
    }
    const previewUrl = URL.createObjectURL(mainFile)
    setMainPreview(previewUrl)
    return () => URL.revokeObjectURL(previewUrl)
  }, [mainFile])

  const profit = useMemo(() => calculateProfit(form), [form])
  const selectedStatus = statusFromProduct(form)

  const setField = (name, value) => {
    setForm((prev) => {
      const next = { ...prev, [name]: value }
      if (name === 'name' && !editing) next.slug = slugify(value)
      return next
    })
  }
  const setAdminField = (name, value) => setAdminDetails((prev) => ({ ...prev, [name]: value }))

  const refreshProductStock = async (productId) => {
    const data = await getProductById(productId)
    const product = data.product
    const stock = Number(product.stock_quantity ?? 0)
    const reserved = Number(product.reserved_stock_quantity ?? 0)
    const available = Number(product.available_stock_quantity ?? (stock - reserved))
    setForm((prev) => ({
      ...prev,
      stock_quantity: stock,
      reserved_stock_quantity: reserved,
      available_stock_quantity: available
    }))
    setStockAdjustValue(String(stock))
    return { stock, reserved, available }
  }

  const validateAdminDetails = () => {
    if (form.publish_to_trade && !(Number(form.trade_price) > 0)) return 'Ingresá el precio mayorista antes de publicar para mayoristas.'
    if (!adminDetails.sku?.trim()) return 'El codigo de producto es obligatorio.'
    if (adminDetails.retail_price !== '' && adminDetails.retail_price !== null && adminDetails.retail_price !== undefined) {
      const retailPrice = Number(adminDetails.retail_price)
      if (!Number.isFinite(retailPrice)) return 'El precio minorista debe ser numerico.'
      if (retailPrice < 0) return 'El precio minorista no puede ser negativo.'
    }
    if (adminDetails.publish_to_retail && Number(adminDetails.retail_price || 0) <= 0) {
      return 'Defini un precio minorista antes de publicar este producto para clientes finales.'
    }
    if (adminDetails.retail_compare_at_price !== '' && Number(adminDetails.retail_compare_at_price) < 0) {
      return 'El precio comparativo no puede ser negativo.'
    }
    const resellerCommission = Number(adminDetails.reseller_commission_amount || 0)
    if (!Number.isFinite(resellerCommission)) return 'La comision del revendedor debe ser numerica.'
    if (resellerCommission < 0) return 'La comision del revendedor no puede ser negativa.'
    if (adminDetails.low_stock_threshold === '' || adminDetails.low_stock_threshold === null || adminDetails.low_stock_threshold === undefined) {
      return 'El stock minimo es obligatorio.'
    }
    const threshold = Number(adminDetails.low_stock_threshold)
    if (!Number.isFinite(threshold) || !Number.isInteger(threshold)) return 'El stock minimo debe ser un numero entero.'
    if (threshold < 0) return 'El stock minimo no puede ser negativo.'
    if (!editing && form.initial_stock !== '' && form.initial_stock !== null && form.initial_stock !== undefined) {
      const initialStock = Number(form.initial_stock)
      if (!Number.isFinite(initialStock) || !Number.isInteger(initialStock)) return 'El stock inicial debe ser un numero entero.'
      if (initialStock < 0) return 'El stock inicial no puede ser negativo.'
      if (initialStock > 0 && adminDetails.track_inventory === false) return 'Para cargar stock inicial, activa Controlar inventario.'
    }
    return ''
  }

  const setStatus = (value) => {
    if (value === 'hidden') {
      setForm((prev) => ({ ...prev, internal_status: 'hidden', public_stock_status: 'consultar_stock' }))
      return
    }
    if (value === 'sold_out') {
      setForm((prev) => ({ ...prev, internal_status: 'active', public_stock_status: 'agotado' }))
      return
    }
    setForm((prev) => ({ ...prev, internal_status: 'active', public_stock_status: 'consultar_stock' }))
  }

  const setFaq = (index, field, value) => {
    setFaqs((prev) => prev.map((faq, itemIndex) => itemIndex === index ? { ...faq, [field]: value } : faq))
  }

  const addFaq = () => setFaqs((prev) => [...prev, { ...emptyFaq }])
  const removeFaq = (index) => setFaqs((prev) => prev.filter((_, itemIndex) => itemIndex !== index))

  const submit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const adminValidationError = validateAdminDetails()
      if (adminValidationError) {
        setError(adminValidationError)
        window.alert(adminValidationError)
        return
      }

      const cleanFaqs = faqs.filter((faq) => faq.question.trim() && faq.answer.trim())
      const productFields = { ...form }
      delete productFields.publish_to_trade
      delete productFields.short_description
      delete productFields.initial_stock
      delete productFields.reserved_stock_quantity
      delete productFields.available_stock_quantity
      const payload = {
        ...productFields,
        barcode: form.barcode?.trim() || null,
        category: null,
        cost_price: Number(form.cost_price || 0),
        trade_price: form.publish_to_trade ? Number(form.trade_price) : null,
        draft_trade_price: !form.publish_to_trade && form.trade_price ? Number(form.trade_price) : null,
        wholesale_price: Number(form.wholesale_price || 0),
        suggested_price: Number(form.suggested_price || 0),
        is_featured: Boolean(form.is_featured),
        sort_priority: Number(form.sort_priority || 0),
        slug: slugify(form.slug || form.name),
        reseller_group_text: JSON.stringify(cleanFaqs)
      }
      delete payload.stock_quantity
      if (!editing) payload.stock_quantity = 0
      const replacements = Object.entries(imageReplacements).map(([imageId, file]) => ({ id: imageId, file }))
      let savedProduct
      const detailsPayload = { ...adminDetails, retail_category_id: retailCategoryIds[0] || '' }
      if (editing) {
        if (id !== form.id) throw new Error(MAIN_IMAGE_CONFLICT)
        savedProduct = await updateProduct(id, payload, { main: mainFile, gallery: galleryFiles }, deleteImages, replacements, loadedMainImage)
        setLoadedMainImage(savedProduct.main_image_url)
        setForm((current) => ({ ...current, main_image_url: savedProduct.main_image_url }))
        setMainFile(null)
        try {
          await saveProductAdminDetails(id, detailsPayload)
          await saveRetailProductCategories(id, retailCategoryIds)
        } catch {
          setError(internalDetailsError)
          window.alert(internalDetailsError)
          return
        }
      } else {
        savedProduct = await createProduct(payload, { main: mainFile, gallery: galleryFiles })
        try {
          await saveProductAdminDetails(savedProduct.id, detailsPayload)
          await saveRetailProductCategories(savedProduct.id, retailCategoryIds)
        } catch {
          setError(internalDetailsError)
          window.alert(internalDetailsError)
          navigate(`/admin/productos/${savedProduct.id}/editar`)
          return
        }

        const initialStock = Number(form.initial_stock || 0)
        if (initialStock > 0 && adminDetails.track_inventory !== false) {
          try {
            await createInventoryMovement({
              product_id: savedProduct.id,
              movement_type: 'opening_balance',
              quantity: initialStock,
              reason: 'Stock inicial',
              notes: 'Creado desde formulario de producto',
              unit_cost_snapshot: form.cost_price,
              source_type: 'product_form',
              source_id: savedProduct.id
            })
          } catch (err) {
            const message = `${stockMovementError}${err.message ? ` Detalle: ${err.message}` : ''}`
            setError(message)
            window.alert(message)
            navigate(`/admin/productos/${savedProduct.id}/editar`)
            return
          }
        }
      }
      if(gift?.changed) {
        try { await seller('set_gift',{id:savedProduct.id,gift:gift.value}) }
        catch { window.alert('Producto guardado. Volvé a editar para marcar la opción de regalo.') }
      }
      if (savedProduct.mainImageCleanupWarning?.code === MAIN_IMAGE_CLEANUP_WARNING.code) {
        window.alert(MAIN_IMAGE_CLEANUP_WARNING.message)
        if(onSaved){onSaved(savedProduct);return}
        navigate('/admin/productos')
        return
      }
      if(onSaved){onSaved({...savedProduct,barcode:payload.barcode});return}
      navigate('/admin/productos', { state: { savedProduct: { id:savedProduct.id, name:form.name, barcode:payload.barcode } } })
    } catch (err) {
      const fallbackMessage = editing ? 'Error al actualizar producto' : 'Error al guardar producto'
      const knownImageError = err.code === 'PRODUCT_GALLERY_PARTIAL_SAVE' || ['Error al reemplazar imagen', MAIN_IMAGE_CONFLICT].includes(err.message)
      const duplicateBarcode = err.code === '23505' && err.message?.includes('products_barcode_unique')
      const message = duplicateBarcode ? 'Otro producto ya tiene ese código de barras.' : knownImageError ? err.message : fallbackMessage
      setError(message)
      window.alert(message)
    } finally {
      setSaving(false)
    }
  }

  const toggleDeleteImage = (imageId) => {
    const willDelete = !deleteImages.includes(imageId)
    setDeleteImages((prev) => willDelete ? [...prev, imageId] : prev.filter((item) => item !== imageId))
    if (willDelete) {
      setImageReplacements((prev) => {
        const next = { ...prev }
        delete next[imageId]
        return next
      })
    }
  }
  const replaceImage = (imageId, file) => {
    setImageReplacements((prev) => {
      const next = { ...prev }
      if (file) next[imageId] = file
      else delete next[imageId]
      return next
    })
    if (file) setDeleteImages((prev) => prev.filter((item) => item !== imageId))
  }

  const createSupplierInline = async (event) => {
    event.preventDefault()
    try {
      const supplier = await saveSupplier(supplierForm)
      const supplierRows = await getSuppliers()
      setSuppliers(supplierRows)
      setAdminField('supplier_id', supplier.id)
      setSupplierForm({ name: '', contact_name: '', phone: '', email: '', city: '' })
      setSupplierModalOpen(false)
    } catch (err) {
      setError(err.message || 'No se pudo crear el proveedor.')
    }
  }

  const adjustPhysicalStock = async () => {
    const target = Number(stockAdjustValue)
    const current = Number(form.stock_quantity || 0)
    const reserved = Number(form.reserved_stock_quantity || 0)
    if (!Number.isFinite(target) || !Number.isInteger(target) || target < 0) {
      setError('El stock fisico real debe ser un numero entero no negativo.')
      return
    }
    if (target < reserved) {
      setError('No podes ajustar el stock fisico por debajo del stock reservado.')
      return
    }
    const delta = target - current
    if (delta === 0) {
      setError('El stock fisico real es igual al actual.')
      return
    }
    try {
      setError('')
      await createInventoryMovement({
        product_id: id,
        movement_type: delta > 0 ? 'adjustment_in' : 'adjustment_out',
        quantity: Math.abs(delta),
        reason: 'Ajuste desde producto',
        notes: `Stock físico real: ${target}`,
        unit_cost_snapshot: form.cost_price
      })
      await refreshProductStock(id)
    } catch (err) {
      setError(err.message || 'No se pudo ajustar el stock.')
    }
  }

  return (
    <div className="admin-page ax-page">
      {!onSaved&&<AdminPageHeader
        eyebrow="Productos"
        title={editing ? 'Editar producto' : 'Agregar producto'}
        actions={<Link className="secondary-button" to="/admin/productos">Volver</Link>}
      />}
      {error && <div className="error-box">{error}</div>}

      <form className="product-form ax-sale-form" onSubmit={submit}>
        <div className="ax-form-main">
        <section className="form-section">
          <h2>Identificación del producto</h2>
          <div className="desk-product-photo">
            <img src={mainPreview || form.main_image_url || '/placeholder.svg'} alt={form.name || 'Producto'} width="320" height="240" decoding="async" onError={imageFallback} />
            <label>{editing ? 'Reemplazar imagen principal' : 'Imagen principal'}<input type="file" accept="image/*" onChange={(e) => setMainFile(e.target.files?.[0] || null)} /></label>
            {(form.main_image_url || mainFile) && (
                <button className="secondary-button danger-action" type="button" onClick={() => {
                  setField('main_image_url', '')
                  setMainFile(null)
                }}>
                  Eliminar imagen principal
                </button>
              )}
          </div>
          <div className="form-grid">
            <label>Título del producto *<input value={form.name} onChange={(e) => setField('name', e.target.value)} required /></label>
            <label>Código interno (SKU) *
              <input value={adminDetails.sku || ''} onChange={(event) => setAdminField('sku', event.target.value)} required />
            </label>
            <div>
              <label>Código de barras
                <input type="text" maxLength={80} autoComplete="off" value={form.barcode || ''} placeholder="Escaneá la etiqueta del producto" onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} onChange={event => setField('barcode', event.target.value)} />
                <small>Si queda vacío, Caja reconoce el SKU.</small>
              </label>
              {!form.barcode && <button type="button" className="secondary-button compact-button" onClick={() => setField('barcode', internalBarcode())}>Generar código interno</button>}
              {eanBars(form.barcode || '') && <button type="button" className="secondary-button compact-button" disabled={!editing || savedBarcode !== form.barcode} title="Guardá el código antes de imprimir" onClick={() => {
                try { printBarcode(form.name, form.barcode) } catch (err) { setError(err.message) }
              }}>Imprimir etiqueta</button>}
            </div>
          </div>
          <details className="product-catalog-settings"><summary>Marca, modelo y presentación en catálogo</summary>
            <div className="form-grid">
            <details><summary>Dirección del producto en el catálogo</summary><label>Identificador de la URL<input value={form.slug} onChange={(e) => setField('slug', e.target.value)} /></label></details>
            <label>Marca<input value={form.brand || ''} onChange={(e) => setField('brand', e.target.value)} /></label>
            <label>Modelo<input value={form.model || ''} onChange={(e) => setField('model', e.target.value)} /></label>
            <label>Estado
              <select value={selectedStatus} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Hay stock</option>
                <option value="sold_out">Agotado</option>
                <option value="hidden">Oculto</option>
              </select>
            </label>
            <div className="ax-readonly-field"><span>Stock disponible</span><strong>{Number(form.available_stock_quantity ?? form.stock_quantity ?? 0)} unidades</strong></div>
            {gift && <label className="checkbox-label"><input type="checkbox" checked={gift.value} onChange={e=>setGift({value:e.target.checked,changed:true})}/> Para regalar en Reventa</label>}
            <label>Destacado
              <select value={form.is_featured ? 'yes' : 'no'} onChange={(e) => setField('is_featured', e.target.value === 'yes')}>
                <option value="no">No</option>
                <option value="yes">Sí</option>
              </select>
            </label>
            <label>Prioridad de orden
              <input type="number" value={form.sort_priority ?? 0} onChange={(e) => setField('sort_priority', e.target.value)} />
              <small>Número más alto = aparece primero en el catálogo.</small>
            </label>
            </div>
          </details>
        </section>

        <section className="form-section">
          <h2>Precios por canal</h2>
          <p>Precios de venta con IVA incluido. {id ? <Link to={'/admin/facturacion?producto='+id} target="_blank">Configurar IVA del producto</Link> : 'Después de guardar, definí la tasa en Facturación → IVA por producto.'}</p>
          <div className="product-cost-row">
            <PriceInput label="Costo" value={form.cost_price} onChange={(value) => setField('cost_price', value)} />
          </div>
          <div className="form-grid price-channels">
            <OptionalPriceInput label="Minorista · cliente final" value={adminDetails.retail_price} onChange={(value) => setAdminField('retail_price', value)} />
            <OptionalPriceInput label="Precio mayorista de retiro" value={form.trade_price ?? ''} onChange={value => setField('trade_price', value)} />
            <PriceInput label="Base de reventa" value={form.wholesale_price} onChange={(value) => setField('wholesale_price', value)} required />
          </div>
          <div className="form-grid price-reference">
            <PriceInput label="Precio sugerido de reventa" value={form.suggested_price} onChange={(value) => setField('suggested_price', value)} required />
            <div className="calculated-box"><span>Comisión estimada de reventa</span><strong>{formatGs(profit)}</strong></div>
          </div>
        </section>

        <details className="form-section"><summary>Comisión registrada en la ficha</summary>
            <OptionalPriceInput label="Importe registrado" value={adminDetails.reseller_commission_amount} onChange={(value) => setAdminField('reseller_commission_amount', value || 0)} />
        </details>

        <section className="form-section">
          <h2>Inventario y proveedor</h2>
          <div className="form-grid">
            <label>Proveedor principal
              <select value={adminDetails.supplier_id || ''} onChange={(event) => setAdminField('supplier_id', event.target.value)}>
                <option value="">Sin proveedor asignado</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
              <button className="secondary-button compact-button" type="button" onClick={() => setSupplierModalOpen(true)}>+ Nuevo proveedor</button>
            </label>

            <label className="checkbox-label"><input type="checkbox" checked={adminDetails.track_inventory !== false} onChange={(event) => setAdminField('track_inventory', event.target.checked)} /> Controlar inventario</label>
            <label>Stock minimo
              <input type="number" min="0" step="1" value={adminDetails.low_stock_threshold ?? 2} onChange={(event) => setAdminField('low_stock_threshold', event.target.value)} />
            </label>
            <div className="ax-readonly-field">
              <span>Inventario</span>
              <strong>{Number(form.stock_quantity || 0)} fisico</strong>
              <small>{Number(form.reserved_stock_quantity || 0)} reservado - {Number(form.available_stock_quantity ?? form.stock_quantity ?? 0)} disponible</small>
              {editing ? <Link className="secondary-button" to={`/admin/inventario/${id}`}>Gestionar inventario</Link> : <small>Disponible después de guardar el producto.</small>}
            </div>
            {!editing && (
              <label>Stock inicial
                <input type="number" min="0" step="1" value={form.initial_stock || ''} onChange={(event) => setField('initial_stock', event.target.value)} placeholder="0" />
                <small>Se registra como stock inicial al guardar.</small>
              </label>
            )}
            {editing && (
              <div className="stock-adjust-box">
                <div>
                  <span>Stock físico</span>
                  <strong>{Number(form.stock_quantity || 0)}</strong>
                  <small>{Number(form.reserved_stock_quantity || 0)} reservado - {Number(form.available_stock_quantity ?? form.stock_quantity ?? 0)} disponible</small>
                </div>
                <label>Stock físico real
                  <input type="number" min="0" step="1" value={stockAdjustValue} onChange={(event) => setStockAdjustValue(event.target.value)} />
                </label>
                <button className="secondary-button" type="button" onClick={adjustPhysicalStock}>Ajustar stock</button>
              </div>
            )}
          </div>
        </section>

        <section className="form-section">
          <h2>Publicación por canal</h2>
          <p className="ax-help-text">Elegi en que catalogos aparece este producto. El cliente final necesita precio minorista.</p>
          <div className="channel-toggle-grid">
            <label className="checkbox-label channel-toggle"><input type="checkbox" checked={Boolean(form.publish_to_trade)} onChange={event => setField('publish_to_trade', event.target.checked)} /><span><strong>Mayoristas</strong><small>Precio por unidad para retiro.</small></span></label>
            <label className="checkbox-label channel-toggle">
              <input type="checkbox" checked={Boolean(adminDetails.publish_to_retail)} onChange={(event) => setAdminField('publish_to_retail', event.target.checked)} />
              <span><strong>Cliente final</strong><small>Camaraza Store con precio minorista.</small></span>
            </label>
            <label className="checkbox-label channel-toggle">
              <input type="checkbox" checked={adminDetails.publish_to_resellers !== false} onChange={(event) => setAdminField('publish_to_resellers', event.target.checked)} />
              <span><strong>Revendedores</strong><small>Catálogo con base de reventa y precio sugerido.</small></span>
            </label>
          </div>
          {!adminDetails.publish_to_retail && !adminDetails.publish_to_resellers && !form.publish_to_trade && (
            <div className="warning-box compact-notice">Este producto no se vera en ningun catalogo publico.</div>
          )}
          <div className="form-grid retail-product-settings">
            <fieldset className="retail-category-multiselect">
              <legend>Categorias de Camaraza Store</legend>
              <div>
                {retailCategories.filter((item) => item.is_active || retailCategoryIds.includes(item.id)).map((item) => {
                  const parent = retailCategories.find((row) => row.id === item.parent_id)
                  return <label key={item.id}><input type="checkbox" checked={retailCategoryIds.includes(item.id)} onChange={(event) => setRetailCategoryIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /><span>{parent ? parent.name + ' / ' : ''}{item.name}</span></label>
                })}
                {!retailCategories.length && <small>No hay categorias creadas.</small>}
              </div>
              <small>Puede pertenecer a varias categorias. El orden por carrusel se gestiona desde Categorias tienda.</small>
            </fieldset>
            <OptionalPriceInput label="Precio anterior retail" value={adminDetails.retail_compare_at_price} onChange={(value) => setAdminField('retail_compare_at_price', value)} />
            <label>Orden retail<input type="number" step="1" value={adminDetails.retail_sort_order} onChange={(event) => setAdminField('retail_sort_order', event.target.value)} /></label>
            <label className="checkbox-label"><input type="checkbox" checked={Boolean(adminDetails.retail_featured)} onChange={(event) => setAdminField('retail_featured', event.target.checked)} /> Destacado en Camaraza Store</label>
          </div>
          <p className="ax-help-text"><Link to="/admin/categorias-retail">Administrar categorias de la tienda</Link></p>
        </section>

        <details className="form-section"><summary>Descripción</summary>
          <div className="form-grid single product-description-wide">
            <label>Descripción<textarea className="product-description-input" rows="10" value={form.long_description || ''} onChange={(e) => setField('long_description', e.target.value)} /></label>
          </div>
        </details>

        <details className="form-section">
          <summary>Entrega y garantía</summary>
          <div className="form-grid">
            <label className="checkbox-label"><input type="checkbox" checked={Boolean(form.delivery_included)} onChange={(e) => setField('delivery_included', e.target.checked)} /> Delivery incluido</label>
            <label>Tiempo de entrega<input value={form.delivery_time || ''} onChange={(e) => setField('delivery_time', e.target.value)} /></label>
            <label>Garantía<input value={form.warranty || ''} onChange={(e) => setField('warranty', e.target.value)} /></label>
          </div>
        </details>

        <details className="form-section">
          <summary>Fotos secundarias y material de venta</summary>

          <div className="form-grid">

            <label>Imágenes secundarias<input type="file" accept="image/*" multiple onChange={(e) => setGalleryFiles(Array.from(e.target.files || []))} /></label>
            <label>Link carpeta Google Drive<input value={form.drive_link || ''} onChange={(e) => setField('drive_link', e.target.value)} /></label>
          </div>
          {existingImages.length > 0 && (
            <div className="existing-images">
              <h3>Fotos actuales</h3>
              {existingImages.map((image) => (
                <label key={image.id} className="image-delete">
                  <img src={image.image_url || '/placeholder.svg'} alt="Producto" width="140" height="140" loading="lazy" decoding="async" onError={imageFallback} />
                  <span><input type="checkbox" checked={deleteImages.includes(image.id)} onChange={() => toggleDeleteImage(image.id)} /> Eliminar</span>
                  <span className="replace-image-control">Reemplazar<input type="file" accept="image/*" onChange={(e) => replaceImage(image.id, e.target.files?.[0] || null)} /></span>
                  {imageReplacements[image.id] && <small>Nueva: {imageReplacements[image.id].name}</small>}
                </label>
              ))}
            </div>
          )}
        </details>

        <details className="form-section">
          <summary>Preguntas frecuentes</summary>
          <div className="faq-admin-list">
            {faqs.map((faq, index) => (
              <div className="faq-admin-row" key={index}>
                <label>Pregunta<input value={faq.question} onChange={(e) => setFaq(index, 'question', e.target.value)} /></label>
                <label>Respuesta<textarea value={faq.answer} onChange={(e) => setFaq(index, 'answer', e.target.value)} /></label>
                {faqs.length > 1 && <button className="secondary-button" type="button" onClick={() => removeFaq(index)}>Quitar</button>}
              </div>
            ))}
          </div>
          <button className="secondary-button" type="button" onClick={addFaq}>Agregar pregunta</button>
        </details>

        </div>

        <StickySummary
          title={form.name || 'Producto'}
          items={[
            { label: 'Estado', value: selectedStatus === 'sold_out' ? 'Agotado' : selectedStatus === 'hidden' ? 'Oculto' : 'Hay stock' },
            { label: 'Base de reventa', value: <MoneyCell value={form.wholesale_price} /> },
            { label: 'Mayorista', value: form.trade_price ? <MoneyCell value={form.trade_price} /> : 'Sin publicar' },
            { label: 'Precio minorista', value: adminDetails.retail_price ? <MoneyCell value={adminDetails.retail_price} /> : '-' },
            { label: 'Stock disponible', value: form.available_stock_quantity === undefined ? (form.stock_quantity === '' ? 'Sin definir' : form.stock_quantity) : form.available_stock_quantity },
          ]}
        >
          {(mainPreview || form.main_image_url) && (
            <img
              className="ax-summary-image"
              src={mainPreview || form.main_image_url || '/placeholder.svg'}
              alt={form.name || 'Producto'}
              width="320"
              height="240"
              decoding="async"
              onError={imageFallback}
            />
          )}
          <button type="submit" className="primary-button big" disabled={saving}>{saving ? 'Guardando...' : 'Guardar producto'}</button>
        </StickySummary>
      </form>

      {supplierModalOpen && (
        <div className="ax-modal-backdrop" role="presentation">
          <form className="ax-status-modal supplier-inline-modal" onSubmit={createSupplierInline} role="dialog" aria-modal="true" aria-label="Nuevo proveedor">
            <header>
              <h2>Nuevo proveedor</h2>
              <button type="button" onClick={() => setSupplierModalOpen(false)}>Cerrar</button>
            </header>
            <div className="form-grid">
              <label>Nombre *<input value={supplierForm.name} onChange={(event) => setSupplierForm((prev) => ({ ...prev, name: event.target.value }))} required /></label>
              <label>Contacto<input value={supplierForm.contact_name} onChange={(event) => setSupplierForm((prev) => ({ ...prev, contact_name: event.target.value }))} /></label>
              <label>Telefono<input value={supplierForm.phone} onChange={(event) => setSupplierForm((prev) => ({ ...prev, phone: event.target.value }))} /></label>
              <label>Email<input value={supplierForm.email} onChange={(event) => setSupplierForm((prev) => ({ ...prev, email: event.target.value }))} /></label>
              <label>Ciudad<input value={supplierForm.city} onChange={(event) => setSupplierForm((prev) => ({ ...prev, city: event.target.value }))} /></label>
            </div>
            <div className="ax-modal-actions">
              <button className="secondary-button" type="button" onClick={() => setSupplierModalOpen(false)}>Cancelar</button>
              <button className="primary-button" type="submit">Guardar proveedor</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
