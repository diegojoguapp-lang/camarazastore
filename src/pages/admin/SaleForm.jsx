import { City, findZone, useOptions, Schedule, Recipient, Pickup, Invoice } from '../../logistics/DispatchFields'
import { atLeast, deliverySlotAvailable, mapsUrl, staffDeliveryCharge } from '../../logistics/model'
import { Money } from '../../logistics/ui'
import { matchesWords } from '../../lib/recordSearch'
import { readWebInquiry } from '../../lib/webInquiry'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Plus, Save, Trash2, X } from 'lucide-react'
import { MoneyInput } from '../../components/MoneyInput'
import { AdminModal, AdminPageHeader } from '../../components/AdminUX'
import { supabase } from '../../lib/supabase'
import { createCustomer, getCustomerByPhone } from '../../lib/customerApi'
import { getAdminSaleById } from '../../lib/adminSalesApi'
import { getFinancialAccounts } from '../../lib/adminFinanceApi'
import { getCollectionSettings, operationRpc, saveOperationSale } from '../../lib/operationApi'
import { businessDate, shiftDate, changeDue } from '../../lib/operationDates'
import { getResellers } from '../../lib/resellerApi'
import { saleStatusLabel } from '../../lib/salesConstants'
import { formatGs } from '../../lib/utils'
import { CancellationFields } from '../../components/CancellationFields'
import { webOrderOptions } from '../../lib/webOrders'
import './saleOperations.css'

const emptyCustomer = { id: '', full_name: '', phone: '', city: '', customer_document: '', shipping_carrier_name: '' }
const emptySale = {
  sale_type: 'reseller',
  reseller_id: '',
  customer_id: '',
  items: [],
  status: 'confirmed',
  cancellation_reason: '',
  cancellation_note: '',
  delivery_charged: null,
  payment_method: 'cash',
  payment_timing: 'on_delivery',
  fulfillment_type: 'delivery',
  delivery_city: '',
  delivery_reference: '',
  delivery_schedule: '',
  admin_notes: '',
  reseller_visible_notes: ''
}
const visibleStatuses = ['confirmed', 'out_for_delivery', 'cancelled']

function numberValue(value) { return Number(value || 0) }
function normalizeFulfillment(value) {
  if (value === 'transportadora') return 'shipping'
  return ['delivery', 'shipping', 'pickup'].includes(value) ? value : 'delivery'
}
function resellerSearchText(reseller) {
  return [reseller.reseller_code, reseller.full_name, reseller.phone, reseller.whatsapp, reseller.city].filter(Boolean).join(' ')
}
function productCode(product) {
  return product.admin_details?.sku || product.id?.slice(0, 8) || '-'
}
function productAvailable(product) {
  if (product.admin_details?.track_inventory === false) return 'Sin control de stock'
  return Number(product.available_stock_quantity ?? (Number(product.stock_quantity || 0) - Number(product.reserved_stock_quantity || 0)))
}
function itemFromProduct(product, saleType) {
  const details = product.admin_details || {}
  const retailPrice = details.retail_price
  const wholesale = Number(product.wholesale_price || 0)
  const unitSalePrice = saleType === 'wholesale' ? Number(product.trade_price || 0) : saleType === 'direct' ? Number(retailPrice || product.suggested_price || 0) : Number(product.suggested_price || wholesale)
  return {
    product_id: product.id,
    product_code_snapshot: productCode(product),
    product_name_snapshot: product.name,
    product_model_snapshot: product.model || '',
    wholesale_price_snapshot: wholesale,
    quantity: 1,
    unit_sale_price: unitSalePrice,
    unit_cost_snapshot: Number(product.cost_price || 0),
    retail_missing: saleType === 'direct' && (retailPrice === null || retailPrice === undefined || retailPrice === '')
  }
}
function appendProduct(sale, product) {
  const existing = sale.items.some(item => item.product_id === product.id)
  const items = existing
    ? sale.items.map(item => item.product_id === product.id ? { ...item, quantity: numberValue(item.quantity) + 1 } : item)
    : [...sale.items, itemFromProduct(product, sale.sale_type)]
  return { ...sale, items }
}

function itemTotals(item, saleType) {
  const quantity = numberValue(item.quantity)
  const subtotal = numberValue(item.unit_sale_price) * quantity
  const cost = numberValue(item.unit_cost_snapshot) * quantity
  const unitCommission = saleType !== 'reseller' ? 0 : Math.max(numberValue(item.unit_sale_price) - numberValue(item.wholesale_price_snapshot), 0)
  return { subtotal, cost, unitCommission, commission: unitCommission * quantity }
}

function Autocomplete({ label, placeholder, query, setQuery, results, renderResult, onSelect, selected, selectedLabel, disabled, onClear, emptyText, onScan }) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef(null)
  const choose = (item) => {
    onSelect(item)
    setQuery('')
    setOpen(false)
    setActiveIndex(0)
  }
  return (
    <div className="ax-autocomplete">
      <label>{label}
        <input
          ref={inputRef}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value)
            setOpen(true)
            setActiveIndex(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false)
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              if (onScan && query.trim().length >= 2 && results.length <= 1) {
                onScan(query.trim(), results[0])
                return
              }
            }
            if (!open || !results.length) return
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActiveIndex((index) => Math.min(index + 1, results.length - 1))
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActiveIndex((index) => Math.max(index - 1, 0))
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              choose(results[activeIndex] || results[0])
            }
          }}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
        />
      </label>
      {open && query.trim() && (
        <div className="ax-autocomplete-menu">
          {results.length ? results.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={index === activeIndex ? 'active' : ''}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item)}
            >
              {renderResult(item)}
            </button>
          )) : <div className="ax-autocomplete-empty">{emptyText || 'Sin resultados.'}</div>}
        </div>
      )}
      {selected && (
        <div className="ax-selected-card">
          <span>{selectedLabel}</span>
          <strong>{selected.title}</strong>
          {selected.subtitle && <small>{selected.subtitle}</small>}
          <div>
            <button type="button" onClick={() => inputRef.current?.focus()} disabled={disabled}>Cambiar</button>
            <button type="button" onClick={onClear} disabled={disabled} aria-label="Quitar seleccion"><X size={14} /></button>
          </div>
        </div>
      )}
    </div>
  )
}

export function SaleForm({ desk = null }) {
  const staff = Boolean(desk)
  const scan = useRef('')
  const [pickedSeller, setPickedSeller] = useState(null)
  const [sellerMatches, setSellerMatches] = useState([])
  const { id } = useParams()
  const navigate = useNavigate()
  const editing = Boolean(id)
  const [products, setProducts] = useState([])
  const [accounts, setAccounts] = useState([])
  const [defaults, setDefaults] = useState({})
  const [searching, setSearching] = useState(false)
  const [resellers, setResellers] = useState([])
  const [customerForm, setCustomerForm] = useState(emptyCustomer)
  const [saleForm, setSaleForm] = useState(() => ({ ...emptySale, sale_type: desk?.initialType || emptySale.sale_type, operation_date: businessDate(), financial_account_id: '', cash_tendered_amount: null }))
  const opts=useOptions()
  const [d,dispatch]=useState({slot:'',reference:'',invoice:'',personal:false,split:0})
  const patch=delta=>dispatch(old=>({...old,...delta}))
  const mode=saleForm.fulfillment_type
  const operational=saleForm.sale_type!=='wholesale'&&saleForm.status!=='cancelled'
  const home=mode==='delivery'
  const zone=home&&findZone(opts,customerForm.city)
  const charge = staffDeliveryCharge(zone, saleForm.delivery_charged)
  const personal=mode==='pickup'&&saleForm.sale_type==='reseller'&&d.personal
  const mixed=operational&&home&&saleForm.payment_method==='cash'&&d.mixed
  const split=mixed?Number(d.split||0):0
  const dispatchForm={...d,personal,split,day:saleForm.operation_date,service:mode,city:customerForm.city}
  const [resellerQuery, setResellerQuery] = useState('')
  const [productQuery, setProductQuery] = useState('')
  const [selectedProductId, setSelectedProductId] = useState('')
  const [customerStatus, setCustomerStatus] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [commercialLocked, setCommercialLocked] = useState(false)

  const [webText,setWebText] = useState('')
  const [webReference,setWebReference] = useState('')
  const [importing,setImporting] = useState(false)
  async function importWeb(event) {
    event.preventDefault()
    setImporting(true)
    setError('')
    try {
      const {reference, lines} = readWebInquiry(webText)
      let data
      const ids = lines.map(([id]) => id)
      if (staff) {
        data = await webOrderOptions('products', { channel: 'direct', ids, reference })
      } else {
        const existing = await supabase.from('sales').select('id').eq('web_request_id',reference).maybeSingle()
        if (existing.error) throw existing.error
        if (existing.data) { navigate('/admin/ventas/' + existing.data.id); return }
        const result = await supabase.from('products').select('id,name,model,wholesale_price,cost_price,admin_details:product_admin_details(sku,retail_price,publish_to_retail)').in('id',ids).eq('internal_status','active')
        if (result.error) throw result.error
        data = result.data
      }
      const items = lines.map(([id,quantity]) => {
        const product = data.find(row=>row.id===id)
        const details = Array.isArray(product?.admin_details) ? product.admin_details[0] : product?.admin_details
        if (!product || !details?.publish_to_retail || !(details.retail_price > 0)) throw new Error('Un artículo ya no está publicado con precio minorista. Revisá el pedido con el cliente.')
        return {...itemFromProduct({...product,admin_details:details}, 'direct'),quantity:Number(quantity)}
      })
      const extract = key => webText.split(/\r?\n/).find(line=>line.startsWith(key))?.slice(key.length).trim() || ''
      const method = ({'Retiro en el local':'pickup',Delivery:'delivery',Encomienda:'shipping'})[extract('Entrega: ')]
      setSaleForm(previous=>({...previous,sale_type:'direct',reseller_id:'',customer_id:'',items,
        fulfillment_type:method || 'delivery',delivery_charged:null,delivery_city:extract('Ciudad/Zona: '),
        delivery_reference:'',admin_notes:extract('Nota: ')}))
      setCustomerForm({...emptyCustomer,full_name:extract('Nombre: '),phone:extract('WhatsApp: '),city:extract('Ciudad/Zona: ')})
      setSelectedProductId('')
      setProductQuery('')
      setResellerQuery('')
      setPickedSeller(null)
      setWebReference(reference)
      setWebText('')
      setMessage('Consulta importada. Revisá los precios actuales y la entrega antes de guardar.')
    } catch(reason) { setError(reason.message) } finally { setImporting(false) }
  }
  const selectedReseller = staff ? pickedSeller : resellers.find((item) => item.id === saleForm.reseller_id)
  const selectedProduct = products.find((item) => item.id === selectedProductId)
  const resellerResults = useMemo(() => {
    const query = resellerQuery.trim()
    if (!query) return []
    return resellers.filter((item) => matchesWords(resellerSearchText(item), query)).slice(0, 8)
  }, [resellerQuery, resellers])
  const productResults = useMemo(() => {
    const query = productQuery.trim()
    if (query.length < 2 || searching) return []
    return products.filter(item => saleForm.sale_type !== 'wholesale' || Number(item.trade_price)>0).slice(0,20)
  }, [productQuery, products, searching, saleForm.sale_type])
  const lines=useMemo(()=>personal?saleForm.items.map(i=>({...i,unit_sale_price:i.wholesale_price_snapshot})):saleForm.items,[personal,saleForm.items])
  const totals = useMemo(() => lines.reduce((acc, item) => {
    const line = itemTotals(item, saleForm.sale_type)
    acc.subtotal += line.subtotal
    acc.cost += line.cost
    acc.commission += line.commission
    return acc
  }, { subtotal: 0, cost: 0, commission: 0 }), [lines, saleForm.sale_type])
  const fee = home ? charge.amount : mode === 'shipping' ? numberValue(saleForm.delivery_charged) : 0
  const totalCollected=totals.subtotal+fee
  const cashPart=totalCollected-split
  const netProfit = totals.subtotal - totals.cost - totals.commission
  const totalUnits = saleForm.items.reduce((sum, item) => sum + numberValue(item.quantity), 0)

  useEffect(() => {
    const term = resellerQuery.trim()
    if (!staff || term.length < 2) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const rows = await operationRpc('web_resale_search', { p_kind: 'seller', p_search: term })
        if (active) setSellerMatches(rows.map(row => ({ id: row.id, full_name: row.name, reseller_code: row.code })))
      } catch (err) { if (active) setError(err.message) }
    }, 200)
    return () => { active = false; clearTimeout(timer) }
  }, [staff, resellerQuery])

  useEffect(() => {
    async function load() {
      try {
        if (staff) {
          const { accounts: rows, ...settings } = await webOrderOptions('settings')
          const defaultId = (kind, preferred) => {
            const options = rows.filter(row => row.account_type === kind)
            return options.find(row => row.id === preferred)?.id || (options.length === 1 ? options[0].id : '')
          }
          const cashId = defaultId('cash', settings.default_cash_account_id)
          setAccounts(rows)
          setDefaults({ default_cash_account_id: cashId, default_transfer_account_id: defaultId('bank', settings.default_transfer_account_id) })
          setSaleForm(prev => ({ ...prev, financial_account_id: cashId }))
          return
        }
        const [resellerRows, accountRows, settings] = await Promise.all([getResellers(), getFinancialAccounts(), getCollectionSettings()])
        setAccounts(accountRows.filter((account) => account.is_active))
        setDefaults(settings)
        if (!editing) setSaleForm((prev) => ({ ...prev, financial_account_id: settings.default_cash_account_id || '' }))
        setResellers(resellerRows.filter((item) => item.is_active))
        if (editing) {
          const sale = await getAdminSaleById(id)
          const saved = await operationRpc('dispatch_for_edit',{sid:id})
          if(saved) dispatch({...saved,mixed:saved.split>0})
          const saleItems = (sale.items || []).map((item) => ({
            product_id: item.product_id || '',
            product_code_snapshot: item.product_sku_snapshot || '',
            product_name_snapshot: item.product_name_snapshot || '',
            product_model_snapshot: item.product_model_snapshot || '',
            wholesale_price_snapshot: Number(item.unit_sale_price || 0) - Number(item.unit_commission_snapshot || 0),
            quantity: item.quantity || 1,
            unit_sale_price: item.unit_sale_price ?? 0,
            unit_cost_snapshot: item.unit_cost_snapshot ?? 0,
            retail_missing: false
          }))
          setSaleForm({
            ...emptySale,
            ...sale,
            expected_status: sale.status,
            sale_type: sale.is_wholesale ? 'wholesale' : sale.sale_type || 'reseller',
            reseller_id: sale.reseller_id || '',
            customer_id: sale.customer_id || '',
            items: saleItems,
            status: visibleStatuses.includes(sale.status) ? sale.status : 'confirmed',
            cancellation_reason: sale.cancellation_reason || '',
            cancellation_note: sale.cancellation_note || '',
            delivery_charged: sale.delivery_charged || 0,
            fulfillment_type: normalizeFulfillment(sale.fulfillment_type),
            payment_method: sale.payment_method || 'cash',
            payment_timing: sale.payment_timing || 'on_delivery'
          })
          if (sale.customer || sale.customer_name_snapshot) {
            setCustomerForm({
              ...emptyCustomer,
              ...(sale.customer || {}),
              full_name: sale.customer?.full_name || sale.customer_name_snapshot || '',
              phone: sale.customer?.phone || sale.customer_phone_snapshot || '',
              city: sale.delivery_city || sale.customer?.city || '',
              customer_document: sale.customer_document || '',
              shipping_carrier_name: sale.shipping_carrier_name || ''
            })
            setCustomerStatus('Cliente cargado.')
          }
          setCommercialLocked(sale.status === 'delivered_paid' || sale.status === 'returned' || sale.commission_paid === true)
        }
      } catch (err) {
        setError(err.message || 'No se pudo cargar el formulario.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [editing, id, staff])

  useEffect(() => {
    let active = true
    if (productQuery.trim().length < 2) { setSearching(false); return }
    setSearching(true)
    const timer = setTimeout(async () => {
      try {
        const term = productQuery.trim()
        const rows = staff
          ? await webOrderOptions('products', { term, channel: saleForm.sale_type })
          : await operationRpc('admin_search_sale_products_v2', { p_search: term })
        if (!active) return
        setProducts(rows)
        if (scan.current === term && rows.length === 1) {
          scan.current = ''
          setSaleForm(prev => appendProduct(prev, rows[0]))
          setProductQuery('')
          setSelectedProductId('')
          setError('')
        }
      } catch (err) { if (active) { setProducts([]); setError(err.message) } }
      finally { if (active) setSearching(false) }
    }, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [productQuery, saleForm.sale_type, staff])

  const setSale = (field, value) => setSaleForm((prev) => ({ ...prev, [field]: value }))
  const setCustomer = (field, value) => {
    setCustomerForm((prev) => ({ ...prev, [field]: value }))
    if (field === 'city') {
      setSale('delivery_city', value)
      if (home) setSale('delivery_charged', null)
    }
    if (field === 'phone') {
      setCustomerStatus('')
      setSale('customer_id', '')
    }
  }
  const changeSaleType = (saleType) => {
    if (commercialLocked) return
    if (staff && saleType === saleForm.sale_type) return
    if (staff) {
      if (saleForm.items.length) { setError('Quitá los productos antes de cambiar el tipo de cliente para aplicar la tarifa correcta.'); return }
      setError('')
      setPickedSeller(null)
      setSelectedProductId('')
      setResellerQuery('')
      setProductQuery('')
    }
    if ((saleType === "wholesale" || saleForm.sale_type === "wholesale") && saleForm.items.length && saleForm.sale_type !== saleType) { setError("Para cambiar el canal mayorista, quitá primero los productos del pedido."); return }
    setSaleForm((prev) => ({
      ...prev,
      sale_type: saleType,
      reseller_id: saleType === 'reseller' ? prev.reseller_id : '',
      fulfillment_type: saleType === 'wholesale' ? 'pickup' : prev.fulfillment_type,
      delivery_charged: saleType === 'wholesale' ? 0 : prev.delivery_charged,
      status: saleType === 'wholesale' && prev.status === 'out_for_delivery' ? 'confirmed' : prev.status,
      items: prev.items.map((item) => {
        const product = products.find((productItem) => productItem.id === item.product_id)
        if (!product) return item
        const next = itemFromProduct(product, saleType)
        return { ...item, unit_sale_price: next.unit_sale_price, wholesale_price_snapshot: next.wholesale_price_snapshot, retail_missing: next.retail_missing }
      })
    }))
    if (saleType === 'direct') setResellerQuery('')
  }
  const findCustomer = async () => {
    if (staff) return // Match by phone at save time without exposing the customer directory.
    const phone = customerForm.phone.trim()
    if (!phone) {
      setCustomerStatus('')
      setSale('customer_id', '')
      return
    }
    try {
      const existing = await getCustomerByPhone(phone)
      if (existing?.id) {
        setCustomerForm((prev) => ({ ...prev,...existing,city:prev.city||existing.city||'' }))
        setSale('customer_id', existing.id)
        setCustomerStatus('Cliente existente reutilizado.')
        return
      }
      setSale('customer_id', '')
      setCustomerStatus('Cliente nuevo. Se creara al guardar.')
    } catch (err) {
      setError(err.message || 'No se pudo buscar el cliente.')
    }
  }
  const addSelectedProduct = () => {
    if (commercialLocked) return
    setError('')
    if (!selectedProduct) {
      setError('Selecciona un producto primero.')
      return
    }
    setSaleForm(prev => appendProduct(prev, selectedProduct))
    setSelectedProductId('')
    setProductQuery('')
  }
  const updateItem = (index, field, value) => {
    if (commercialLocked) return
    setSaleForm((prev) => ({ ...prev, items: prev.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value, retail_missing: false } : item) }))
  }
  const removeItem = (index) => {
    if (commercialLocked) return
    setSaleForm((prev) => ({ ...prev, items: prev.items.filter((_, itemIndex) => itemIndex !== index) }))
  }
  const validate = () => {
    if(operational){
      if (customerForm.full_name.trim().length < 3) return 'Ingresá el nombre del cliente con al menos 3 caracteres.'
      if(!/^\d{8,15}$/.test((customerForm.phone||'').replace(/\D/g,'')))return 'Revisá el número de WhatsApp.'
      if(home){
        if (!zone) return 'Elegí una ciudad habilitada para el delivery.'
        if (!saleForm.operation_date) return 'Elegí el día de entrega.'
        if (!deliverySlotAvailable(zone, saleForm.operation_date, d.slot, opts.now))
          return 'El horario elegido ya no está disponible. Elegí «Coordinar después» para guardar la venta.'
        if (!charge.valid) return 'Ingresá el costo del delivery entre 0 y 99.999.999 Gs.'
        if(!mapsUrl(d.map||'')||(d.district||'').trim().length<2||(d.reference||'').trim().length<3||d.reference?.length>350)return 'Completá la dirección, el enlace de Google Maps y las referencias.'
      }
      if(mode==='shipping'&&(saleForm.payment_method!=='transfer'||!atLeast(saleForm.operation_date,'13:00',opts.now||new Date().toISOString(),0)))return 'Para encomiendas, elegí transferencia y una fecha con recepción abierta.'
      if(mixed&&!(split>0&&cashPart>0))return 'La parte por transferencia debe ser mayor a cero y menor al total.'
      if((saleForm.payment_method==='transfer'||mixed)&&(d.payer||'').trim().length<2)return 'Ingresá el titular de la transferencia.'
      if(!d.invoice)return 'Indicá si requiere factura.'
    }
    if (importing) return 'Esperá a que termine la importación.'
    if (commercialLocked) return 'Esta venta ya esta finalizada o tiene comision pagada. No se pueden editar datos comerciales.'
    if (saleForm.sale_type === 'reseller' && !saleForm.reseller_id) return 'Selecciona un revendedor.'
    if (!customerForm.full_name.trim()) return 'Nombre del cliente es obligatorio.'
    if (staff && !customerForm.phone.trim()) return 'Ingresá el celular del cliente.'
    if (staff && saleForm.status === 'cancelled' && !saleForm.cancellation_reason) return 'Elegí el motivo de cancelación.'
    if (saleForm.fulfillment_type === 'delivery' && !customerForm.phone.trim()) return 'WhatsApp del cliente es obligatorio para delivery.'
    if (saleForm.fulfillment_type === 'delivery' && !customerForm.city?.trim()) return 'Ciudad es obligatoria para delivery.'
    if (saleForm.fulfillment_type === 'shipping') {
      if (!customerForm.phone.trim()) return 'WhatsApp del cliente es obligatorio para encomienda.'
      if (!customerForm.customer_document.trim()) return 'Cedula es obligatoria para encomienda.'
      if (!customerForm.city.trim()) return 'Ciudad es obligatoria para encomienda.'
      if (!customerForm.shipping_carrier_name.trim()) return 'Transportadora es obligatoria para encomienda.'
    }
    if (!saleForm.items.length) return 'Agrega al menos un producto.'
    if (staff && saleForm.sale_type === 'wholesale' && totals.subtotal < 1000000) return 'La compra mínima mayorista es de 1.000.000 Gs.'
    if (!saleForm.operation_date) return 'Selecciona la fecha de operacion.'
    if (!saleForm.financial_account_id) return 'Selecciona una cuenta de cobro.'
    if (saleForm.payment_method === 'cash') {
      try { changeDue(cashPart, saleForm.cash_tendered_amount) } catch (err) { return err.message }
    }
    if (numberValue(saleForm.delivery_charged) < 0) return 'El envio no puede ser negativo.'
    for (const item of lines) {
      if (!item.product_id) return 'Todas las filas deben tener producto.'
      const quantity = Number(item.quantity)
      if (!Number.isInteger(quantity) || quantity <= 0) return 'La cantidad debe ser un numero entero mayor a cero.'
      if (numberValue(item.unit_sale_price) < 0) return 'El precio no puede ser negativo.'
      if (saleForm.sale_type === 'reseller' && numberValue(item.unit_sale_price) < numberValue(item.wholesale_price_snapshot)) return `El precio de venta no puede ser menor a la base de reventa de ${formatGs(item.wholesale_price_snapshot)}`
      if (saleForm.sale_type === 'wholesale' && !Number(item.unit_sale_price)) return 'Cargá el precio mayorista del producto.'
      if (item.retail_missing) return 'Hay productos sin precio minorista interno. Carga un precio o revisa el producto.'
    }
    return ''
  }
  const requestConfirmation = (event) => {
    event.preventDefault()
    const validation = validate()
    if (validation) {
      setSaveError(validation)
      const focus=event.currentTarget.querySelector('input:invalid,select:invalid,.cz-dispatch button[aria-pressed="false"],.cz-dispatch input')
      focus?.focus()
      return
    }
    setSaveError('')
    setError('')
    setConfirmOpen(true)
  }
  const confirmSave = async () => {
    const validation = validate()
    if (validation) {
      setSaveError(validation)
      setConfirmOpen(false)
      return
    }
    try {
      setSaving(true)
      setError('')
      setMessage('')
      let customerId = saleForm.customer_id || null
      if (!staff && !customerId && customerForm.phone.trim()) {
        const customer = await createCustomer({
          full_name: customerForm.full_name,
          phone: customerForm.phone,
          city: customerForm.city || null,
          neighborhood: null,
          address: null,
          map_url: null,
          reference: null
        })
        customerId = customer.id
      }
      const fulfillmentType = normalizeFulfillment(saleForm.fulfillment_type)
      const payload = {
        ...saleForm,
        commercial_channel: saleForm.sale_type,
        customer_id: customerId,
        reseller_id: saleForm.sale_type === 'direct' ? null : saleForm.reseller_id,
        customer_name: customerForm.full_name,
        customer_phone: customerForm.phone,
        customer_document: fulfillmentType === 'shipping' ? customerForm.customer_document : null,
        shipping_carrier_name: fulfillmentType === 'shipping' ? customerForm.shipping_carrier_name : null,
        delivery_city: fulfillmentType === 'pickup' ? null : customerForm.city || saleForm.delivery_city,
        dispatch: {
          ...dispatchForm,
          ...(home && charge.changed ? { cityRate: charge.rate } : {}),
          payer: mixed || saleForm.payment_method === 'transfer' ? d.payer : '',
          buyer: d.invoice === 'yes' ? d.buyer : null,
        },
        delivery_reference: home?d.reference:null,
        delivery_schedule: fulfillmentType === 'pickup' ? null : saleForm.delivery_schedule,
        delivery_charged:fee,
        fulfillment_type: fulfillmentType,
        items: lines.map((item) => ({ product_id: item.product_id, quantity: Number(item.quantity), unit_sale_price: Number(item.unit_sale_price || 0) }))
      }
      if (staff) {
        payload.web_request_id = webReference || null
        payload.items = payload.items.map((item, index) => ({ ...item, base: saleForm.items[index].wholesale_price_snapshot }))
        await desk.save(payload, selectedReseller, totalCollected)
        return
      }
      const result = webReference ? { id:await operationRpc('admin_save_web_request', {p_reference:webReference,p_payload:payload}) } : await saveOperationSale(editing ? id : null, payload)
      setMessage(editing ? 'Venta actualizada.' : 'Venta creada correctamente.')
      navigate(`/admin/ventas/${result.id || id}`)
    } catch (err) {
      setSaveError(err.message || 'No se pudo guardar la venta.')
      setConfirmOpen(false)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="admin-page ax-page"><p>Cargando...</p></div>

  return (
    <div className="admin-page ax-page ax-sale-desktop-page">
      <AdminPageHeader
        title={editing ? 'Editar pedido' : 'Crear pedido'}
        actions={staff ? <button type="button" className="secondary-button" disabled={saving} onClick={desk.cancel}><ArrowLeft size={16} /> Ver pedidos</button> : <Link className="secondary-button" to="/admin/ventas"><ArrowLeft size={16} /> Volver</Link>}
      />
      {error && <div role="alert" className="error-box">{error}</div>}
      {message && <div className="toast">{message}</div>}
      {commercialLocked && <div className="warning-box">Venta finalizada o con comision pagada. Los datos comerciales quedan solo lectura.</div>}

      {!editing && !saleForm.items.length && !webReference && <details className="ax-panel"><summary>Pegar pedido de WhatsApp</summary><form onSubmit={importWeb}><label>Mensaje recibido por WhatsApp<textarea value={webText} onChange={e=>setWebText(e.target.value)} required /></label><button disabled={importing} type="submit">{importing ? 'Buscando artículos…' : 'Cargar productos del mensaje'}</button></form></details>}
      <form className="ax-sale-form ax-sale-form-full" onSubmit={requestConfirmation} onChange={() => setSaveError('')} onClick={event => { if (saveError && event.target.closest('button[type="button"]')) setSaveError('') }}>
        <section className="form-section ax-erp-section">
          <div className="ax-section-heading">
            <h2>Tipo de cliente</h2>
            <div className="ax-quick-filters">
              <button type="button" className={saleForm.sale_type === 'direct' ? 'active' : ''} disabled={commercialLocked || Boolean(webReference)} onClick={() => changeSaleType('direct')}>Cliente final</button>
              <button type="button" className={saleForm.sale_type === 'wholesale' ? 'active' : ''} disabled={commercialLocked || Boolean(webReference)} onClick={() => changeSaleType('wholesale')}>Mayorista</button>
              <button type="button" className={saleForm.sale_type === 'reseller' ? 'active' : ''} disabled={commercialLocked || Boolean(webReference)} onClick={() => changeSaleType('reseller')}>Revendedor</button>
            </div>
          </div>
          {staff && saleForm.sale_type === 'wholesale' && <p className="ax-help-text">Solo para retiro en el local. Compra mínima de 1.000.000 Gs.</p>}
          {saleForm.sale_type === 'reseller' && (
            <Autocomplete
              label="Buscar revendedor"
              placeholder="Nombre, código o WhatsApp"
              query={resellerQuery}
              setQuery={value => { setSellerMatches([]); setResellerQuery(value) }}
              results={staff ? sellerMatches : resellerResults}
              disabled={commercialLocked}
              onSelect={(reseller) => { setPickedSeller(reseller); setSale('reseller_id', reseller.id) }}
              onClear={() => {
                setPickedSeller(null)
                setSale('reseller_id', '')
                setResellerQuery('')
              }}
              selected={selectedReseller ? { title: `${selectedReseller.reseller_code || 'REV'} - ${selectedReseller.full_name || 'Sin nombre'}`, subtitle: selectedReseller.city || selectedReseller.phone || '' } : null}
              selectedLabel="Revendedor seleccionado"
              emptyText="No hay revendedores con esa busqueda."
              renderResult={(item) => (
                <>
                  <strong>{item.reseller_code || 'REV'} - {item.full_name || 'Sin nombre'}</strong>
                  {!staff && <span>{item.phone || item.whatsapp || item.city || 'Sin contacto'}</span>}
                </>
              )}
            />
          )}
        </section>

        <section className="form-section ax-erp-section">
          <div className="ax-section-heading">
            <h2>Cliente y entrega</h2>
            <div className="ax-fulfillment-tabs">
              {[['delivery', 'Delivery'], ['shipping', 'Encomienda'], ['pickup', 'Pasa a buscar']].map(([value, label]) => (
                <button key={value} type="button" disabled={commercialLocked || (saleForm.sale_type === 'wholesale' && value !== 'pickup')} className={saleForm.fulfillment_type === value ? 'active' : ''} onClick={() => {if(value===mode)return
                  patch({personal:false,mixed:false,slot:'',split:0})
                  setSaleForm(prev => ({
                  ...prev, fulfillment_type: value, delivery_charged:null,cash_tendered_amount:null,
                  ...(value==='shipping'?{payment_method:'transfer',financial_account_id:defaults.default_transfer_account_id||''}:{}),
                  status: value === 'pickup' && prev.status === 'out_for_delivery' ? 'confirmed' : prev.status
                }))}}>{label}</button>
              ))}
            </div>
          </div>
          <div className="form-grid ax-dense-grid">
            <label>Nombre del cliente *<input value={customerForm.full_name || ''} onChange={(event) => setCustomer('full_name', event.target.value)} disabled={commercialLocked} required /></label>
            {saleForm.fulfillment_type === 'pickup' && <label>Celular para retirar *<input required={staff||operational} type="tel" autoComplete="tel" placeholder="09XX XXX XXX" value={customerForm.phone || ''} onBlur={findCustomer} onChange={event => setCustomer('phone', event.target.value)} disabled={commercialLocked} /><small>Caja puede buscar este pedido por celular o por número de pedido.</small></label>}
            {saleForm.fulfillment_type !== 'pickup' && (
              <>
                <label>WhatsApp *<input type="tel" value={customerForm.phone || ''} onBlur={findCustomer} onChange={(event) => setCustomer('phone', event.target.value)} disabled={commercialLocked} required /></label>
                {home?<City opts={opts} city={customerForm.city} showTariff={false} disabled={commercialLocked} choose={city=>{setCustomer('city',city);patch({slot:''})}}/>:<label>Ciudad *<input value={customerForm.city || ''} onChange={(event) => setCustomer('city', event.target.value)} disabled={commercialLocked} required /></label>}
              </>
            )}
            {home && zone && (
              <div className="ax-delivery-charge">
                <Money
                  label="Costo del delivery (Gs.)"
                  required
                  disabled={commercialLocked}
                  value={charge.value}
                  onFocus={event => event.target.select()}
                  onChange={value => setSale('delivery_charged', value)}
                  aria-describedby="delivery-rate"
                  aria-invalid={!charge.valid}
                />
                <div id="delivery-rate">
                  <strong>Zona {zone.zone} · Tarifa {formatGs(charge.rate)}</strong>
                  <small aria-live="polite">
                    {!charge.valid ? 'Ingresá de 0 a 99.999.999 Gs.' :
                      charge.changed && fee === 0 ? 'Envío gratis solo para este pedido.' :
                      'Podés cambiar el importe solo para este pedido.'}
                  </small>
                </div>
                {!commercialLocked && (charge.changed || !charge.valid) && (
                  <button type="button" className="secondary-button" onClick={() => setSale('delivery_charged', null)}>
                    Usar tarifa de la ciudad
                  </button>
                )}
              </div>
            )}
            {saleForm.fulfillment_type === 'shipping' && (
              <>
                <label>Cédula *<input value={customerForm.customer_document || ''} onChange={(event) => setCustomer('customer_document', event.target.value)} disabled={commercialLocked} required /></label>
                <label>Transportadora *<input value={customerForm.shipping_carrier_name || ''} onChange={(event) => setCustomer('shipping_carrier_name', event.target.value)} disabled={commercialLocked} required /></label>
                <MoneyInput label="Precio del envío" value={saleForm.delivery_charged} onChange={(value) => setSale('delivery_charged', value)} />
              </>
            )}
          </div>
          {operational&&<fieldset disabled={commercialLocked} className="lg cz-dispatch lg-two">
            <section className="lg-stack">
            {mode==='pickup'&&saleForm.sale_type==='reseller'&&<Pickup personal={personal} change={personal=>patch({personal,contact:'',recipient:''})}/>}
            <Schedule f={dispatchForm} opts={opts} refNumber={saleForm.sale_number} change={delta=>{if(delta.day)setSale('operation_date',delta.day);patch(delta)}}/>
            </section><Recipient f={dispatchForm} change={patch}/>
          </fieldset>}
          {customerStatus && <p className="ax-help-text">{customerStatus}</p>}
        </section>

        <section className="form-section ax-erp-section">
          <h2>Buscar y agregar producto</h2>
          {!commercialLocked && (
            <div className="ax-add-product-row">
              <Autocomplete
                label="Producto"
                placeholder="Código, nombre, marca o modelo"
                query={productQuery}
                setQuery={value => {
                  scan.current = ''
                  if (value) { setSelectedProductId(''); setProducts([]) }
                  setProductQuery(value)
                }}
                onScan={staff ? (term, product) => {
                  if (!product) { scan.current = term; return }
                  setSaleForm(prev => appendProduct(prev, product))
                  setProductQuery('')
                  setSelectedProductId('')
                  setError('')
                } : undefined}
                results={productResults}
                onSelect={(product) => setSelectedProductId(product.id)}
                onClear={() => {
                  setSelectedProductId('')
                  setProductQuery('')
                }}
                selected={selectedProduct ? { title: selectedProduct.name, subtitle: `${productCode(selectedProduct)} - Disponible: ${productAvailable(selectedProduct)}` } : null}
                selectedLabel="Producto seleccionado"
                emptyText={searching ? 'Buscando...' : 'No hay productos con esa busqueda.'}
                renderResult={(item) => (
                  <>
                    <img src={item.main_image_url || '/placeholder.svg'} alt="" width="56" height="56" loading="lazy" decoding="async" style={{ objectFit: 'contain' }} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = '/placeholder.svg' }} />
                    <strong>{productCode(item)}</strong>
                    <span>{item.name}</span>
                    <small>{[item.brand, item.model].filter(Boolean).join(' - ') || 'Sin marca/modelo'} - Disponible: {productAvailable(item)} - {saleForm.sale_type === 'wholesale' ? formatGs(item.trade_price) : saleForm.sale_type === 'direct' ? formatGs(item.admin_details?.retail_price || item.suggested_price) : formatGs(item.wholesale_price)}</small>
                  </>
                )}
              />
              <button className="primary-button" type="button" onClick={addSelectedProduct}><Plus size={16} /> Agregar</button>
            </div>
          )}
        </section>

        <section className="form-section ax-erp-section">
          <div className="ax-section-heading">
            <h2>Productos de la venta</h2>
            <div className="ax-mini-total"><span>{saleForm.items.length} {saleForm.items.length === 1 ? 'producto' : 'productos'} / {totalUnits} {totalUnits === 1 ? 'unidad' : 'unidades'}</span><strong>{formatGs(totalCollected)}</strong></div>
          </div>
          <div className="ax-sale-items-table ax-sale-items-table-pro">
            <div className="ax-sale-items-head"><span>Producto</span><span>Código</span><span>Cant.</span><span>Precio unit.</span><span>Precio base</span><span>Comisión</span><span>Subtotal</span><span /></div>
            {lines.map((item, index) => {
              const line = itemTotals(item, saleForm.sale_type)
              return (
                <div className="ax-sale-item-line" key={`${item.product_id}-${index}`}>
                  <div><strong>{item.product_name_snapshot}</strong><small>{item.product_model_snapshot}</small></div>
                  <span>{item.product_code_snapshot || '-'}</span>
                  <label>{staff && <span className="web-item-label">Cantidad</span>}<input type="number" min="1" step="1" value={item.quantity} onChange={(event) => updateItem(index, 'quantity', event.target.value)} disabled={commercialLocked} /></label>
                  <MoneyInput label={staff ? <span className="web-item-label">Precio unitario</span> : null} value={item.unit_sale_price} onChange={(value) => updateItem(index, 'unit_sale_price', value)} disabled={commercialLocked || personal || saleForm.sale_type === 'wholesale' || (staff && saleForm.sale_type === 'direct')} />
                  <strong>{staff && <span className="web-item-label">Precio base</span>}{formatGs(item.wholesale_price_snapshot)}</strong>
                  <strong>{staff && <span className="web-item-label">Comisión</span>}{formatGs(line.commission)}</strong>
                  <strong>{staff && <span className="web-item-label">Subtotal</span>}{formatGs(line.subtotal)}</strong>
                  {!commercialLocked && <button className="icon-button" type="button" onClick={() => removeItem(index)} aria-label="Eliminar producto"><Trash2 size={16} /></button>}
                </div>
              )
            })}
            {!saleForm.items.length && <div className="empty-state">Agrega productos para guardar la venta.</div>}
          </div>
        </section>

        <section className="form-section ax-erp-section">
          <h2>Estado y notas</h2>
          <div className="form-grid ax-dense-grid">
            <label>Estado inicial<select value={saleForm.status} onChange={(event) => setSale('status', event.target.value)}>{visibleStatuses.filter(status => status!=='out_for_delivery'||commercialLocked).map((status) => <option key={status} value={status}>{saleStatusLabel(status)}</option>)}</select></label>
            {saleForm.status === 'cancelled' && <><CancellationFields reason={saleForm.cancellation_reason} onChange={(value) => setSale('cancellation_reason', value)} /><label>Nota de cancelacion<textarea value={saleForm.cancellation_note} onChange={(event) => setSale('cancellation_note', event.target.value)} /></label></>}
            {!operational&&<><label>Fecha de operación<input type="date" value={saleForm.operation_date || ''} disabled={commercialLocked} onChange={(event) => setSale('operation_date', event.target.value)} required /></label>
            <div className="ax-quick-filters">{[[businessDate(), 'Hoy'], [shiftDate(businessDate(), 1), 'Mañana']].map(([date, label]) => <button key={date} type="button" disabled={commercialLocked} className={saleForm.operation_date === date ? 'active' : ''} onClick={() => setSale('operation_date', date)}>{label}</button>)}</div></>}
          </div>
          <details className="desk-disclosure"><summary>Notas del pedido</summary><label>Notas internas<textarea value={saleForm.admin_notes || ''} onChange={(event) => setSale('admin_notes', event.target.value)} /></label><label>Notas para el revendedor<textarea value={saleForm.reseller_visible_notes || ''} onChange={(event) => setSale('reseller_visible_notes', event.target.value)} /></label></details>
        </section>

        <section className="form-section ax-erp-section">
          <h2>Cobro</h2>
          {staff && <p className="ax-help-text">Guardar el pedido no registra un cobro.</p>}
          <div className="form-grid ax-dense-grid">
            <label>Forma de pago<select value={mixed?'split':saleForm.payment_method} disabled={commercialLocked} onChange={(event) => {
              const method = event.target.value==='split'?'cash':event.target.value
              patch({mixed:event.target.value==='split',split:0})
              setSaleForm((prev) => ({ ...prev, payment_method: method, financial_account_id: (method === 'cash' ? defaults.default_cash_account_id : defaults.default_transfer_account_id) || '', cash_tendered_amount: null }))
            }}>{mode!=='shipping'&&<option value="cash">Efectivo</option>}<option value="transfer">Transferencia</option>{home&&<option value="split">Efectivo y transferencia</option>}</select></label>
            {mixed&&<MoneyInput label="Parte por transferencia" value={d.split} onChange={split=>patch({split})}/>}
            {operational&&(mixed||saleForm.payment_method==='transfer')&&<label>Nombre del titular de la transferencia<input required minLength={2} maxLength={120} value={d.payer||''} onChange={e=>patch({payer:e.target.value})}/></label>}
            {operational&&<div className="lg"><Invoice f={d} change={patch}/></div>}
            <label>Cuenta de cobro<select value={saleForm.financial_account_id || ''} disabled={commercialLocked} onChange={(event) => setSale('financial_account_id', event.target.value)} required><option value="">Seleccionar cuenta</option>{accounts.filter((account) => account.account_type === (saleForm.payment_method === 'cash' ? 'cash' : 'bank')).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
            {saleForm.payment_method === 'cash' && <>
              <label className="checkbox-label"><input type="checkbox" disabled={commercialLocked} checked={saleForm.cash_tendered_amount !== null && saleForm.cash_tendered_amount !== undefined} onChange={(event) => setSale('cash_tendered_amount', event.target.checked ? cashPart : null)} /> Necesita vuelto</label>
              {saleForm.cash_tendered_amount !== null && saleForm.cash_tendered_amount !== undefined && <><MoneyInput label="Paga con" value={saleForm.cash_tendered_amount} disabled={commercialLocked} onChange={(value) => setSale('cash_tendered_amount', value)} /><p>Vuelto: {Number(saleForm.cash_tendered_amount) >= cashPart ? formatGs(Number(saleForm.cash_tendered_amount) - cashPart) : 'El monto no cubre el total'}</p></>}
            </>}
          </div>
        </section>

        {saveError && <div className="error-box" role="alert">{saveError}</div>}
        <div className="ax-form-footer">
          {staff ? <button type="button" className="secondary-button" onClick={desk.cancel} disabled={saving}>Cancelar</button> : <Link className="secondary-button" to="/admin/ventas">Cancelar</Link>}
          <button className="primary-button" type="submit" disabled={saving || commercialLocked}><Save size={18} /> Guardar pedido</button>
        </div>
      </form>

      <AdminModal
        open={confirmOpen}
        title="Confirmar venta"
        size="lg"
        onClose={() => !saving && setConfirmOpen(false)}
        footer={(
          <>
            <button className="secondary-button" type="button" onClick={() => setConfirmOpen(false)} disabled={saving}>Volver a editar</button>
            <button className="primary-button" type="button" onClick={confirmSave} disabled={saving}><Check size={16} /> {saving ? 'Guardando...' : 'Confirmar y guardar'}</button>
          </>
        )}
      >
        <div className="ax-confirm-grid">
          <div><span>Tipo</span><strong>{saleForm.sale_type === 'wholesale' ? 'Mayorista' : saleForm.sale_type === 'direct' ? 'Cliente final' : 'Revendedor'}</strong></div>
          {saleForm.sale_type === 'reseller' && <div><span>Revendedor</span><strong>{selectedReseller ? `${selectedReseller.reseller_code || 'REV'} - ${selectedReseller.full_name}` : '-'}</strong></div>}
          <div><span>Cliente</span><strong>{customerForm.full_name || '-'}</strong></div>
          {personal&&<strong>Retira el revendedor · Solo base, sin comisión</strong>}{mixed&&<p>Transferencia {formatGs(split)} · Efectivo {formatGs(cashPart)}</p>}<div><span>Tipo de entrega</span><strong>{saleForm.fulfillment_type === 'shipping' ? 'Encomienda' : saleForm.fulfillment_type === 'pickup' ? 'Pasa a buscar' : 'Delivery'}</strong></div>
          {staff && <><div><span>Celular</span><strong>{customerForm.phone}</strong></div>
          {saleForm.fulfillment_type !== 'pickup' && <div><span>Ciudad</span><strong>{customerForm.city}</strong></div>}
          {saleForm.fulfillment_type === 'shipping' && <div><span>Transportadora</span><strong>{customerForm.shipping_carrier_name}</strong></div>}
          <div><span>Fecha de operación</span><strong>{saleForm.operation_date.split('-').reverse().join('/')}</strong></div></>}
          <div><span>Estado inicial</span><strong>{saleStatusLabel(saleForm.status)}</strong></div>
        </div>
        <div className="ax-confirm-table">
          <div className="ax-confirm-head"><span>Producto</span><span>Cant.</span><span>Unitario</span><span>Subtotal</span><span>Comision</span></div>
          {lines.map((item, index) => {
            const line = itemTotals(item, saleForm.sale_type)
            return (
              <div key={`${item.product_id}-${index}`}>
                <span>{item.product_name_snapshot}</span>
                <span>{item.quantity}</span>
                <span>{formatGs(item.unit_sale_price)}</span>
                <span>{formatGs(line.subtotal)}</span>
                <span>{saleForm.sale_type === 'reseller' ? formatGs(line.commission) : '-'}</span>
              </div>
            )
          })}
        </div>
        <div className="ax-confirm-totals">
          <div><span>Subtotal productos</span><strong>{formatGs(totals.subtotal)}</strong></div>
          <div><span>{home && charge.changed ? 'Envío ajustado' : 'Envío'}</span><strong>{formatGs(fee)}</strong></div>
          <div><span>Total a cobrar</span><strong>{formatGs(totalCollected)}</strong></div>
          {saleForm.sale_type === 'reseller' && <div><span>Comisión total</span><strong>{formatGs(totals.commission)}</strong></div>}
          {staff ? <div><span>Forma de pago</span><strong>{saleForm.payment_method === 'cash' ? 'Efectivo' : 'Transferencia'} · {accounts.find(a => a.id === saleForm.financial_account_id)?.name}</strong></div> : <div><span>Ganancia operativa</span><strong className={netProfit < 0 ? 'ax-negative' : ''}>{formatGs(netProfit)}</strong></div>}
        </div>

      </AdminModal>
    </div>
  )
}
