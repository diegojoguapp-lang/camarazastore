import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, ChevronDown, Minus, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { getFlexibleSale, saveFlexibleSale } from '../lib/flexibleSales'
import { orderCode } from '../lib/operationDates'
import { matchesWords } from '../lib/recordSearch'
import { formatGs } from '../lib/utils'
import { GuaraniInput } from './GuaraniInput'
import { BillingDialog } from './Billing'
import { accountId, actionFields, initialForm, patchForm, paymentAccounts, saleAmounts, salePayload } from './flexibleSaleModel'
import './flexibleSale.css'

const headings = { quick: 'Venta rápida', edit: 'Editar pedido', collect: 'Cobrar pedido' }
const commercial = { pending: 'Pendiente', confirmed: 'Confirmado', sold: 'Vendido', cancelled: 'Cancelado' }
const logistics = { unprepared: 'Sin preparar', prepared: 'Preparado', assigned: 'Asignado', in_transit: 'En camino', delivered: 'Entregado', returned: 'Devuelto' }
const services = { pickup: 'Retiro en el local', delivery: 'Delivery', express: 'Express', shipping: 'Encomienda' }
const methods = { cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta' }
const actions = { both: 'Cobrar y entregar', collect: 'Cobrar sin entregar', deliver: 'Entregar sin cobrar', save: 'Guardar sin cobrar', refund: 'Registrar reintegro' }

export function FlexibleSale({ saleId, onSaved, label, className, mode = saleId ? 'edit' : 'quick', defaults }) {
  const [opened, setOpened] = useState(null)
  const [billing, setBilling] = useState(null)
  const title = label || headings[mode]
  return <>
    <button type="button" className={className || (mode === 'quick' ? 'primary-button' : 'secondary-button')}
      aria-haspopup="dialog" onClick={e => {
        e.stopPropagation()
        setOpened({ saleId, mode, defaults })
      }}>
      {!label && mode === 'quick' && <Plus size={16} aria-hidden="true" />}
      {!label && mode === 'edit' && <Pencil size={15} aria-hidden="true" />}
      {title}
    </button>
    {opened && createPortal(<SaleDialog {...opened} close={() => setOpened(null)} onSaved={(result, prepareInvoice) => {
      setOpened(null)
      if (prepareInvoice) setBilling(result)
      else onSaved?.(result)
    }} />, document.body)}
    {billing && <BillingDialog number={billing.number} close={() => { setBilling(null); onSaved?.(billing) }} />}
  </>
}

function Details({ data, form, patch, edit, products, totals }) {
  const input = (field, label, type = 'text') => <label>{label}<input type={type}
    value={form[field]} onChange={e => patch({[field]: e.target.value})} /></label>
  const suggested = Math.max(0, form.items.reduce((sum, item) => {
    const base = products.get(item.product_id)?.wholesale_price ?? item.unit_sale_price
    return sum + item.quantity * (item.unit_sale_price - base)
  }, 0) - Number(form.discount))
  const delivery = form.service === 'delivery' || form.service === 'express'
  const completingPickup = form.id && form.service === 'pickup' && form.logistics === 'delivered'
  return <>
    <section className="fxs-card">
      <div className="fxs-pair">
        {input('day', form.service === 'pickup' && !completingPickup ? 'Fecha de venta' : 'Fecha de entrega', 'date')}
        <Select label="Tipo de entrega" value={form.service} options={services}
          onChange={service => patch(service === 'pickup' ? {service, driver_id: '', slot: '', fee: 0} :
            service === 'shipping' ? {service, driver_id: ''} : {service})} />
      </div>
      {form.day !== data.today && <div className="fxs-date">
        <small>Se registrará con la fecha indicada.</small>
        <button type="button" onClick={() => patch({day: data.today})}>Usar hoy</button>
      </div>}
      {form.service !== 'pickup' && <>
        {delivery && !totals.inactive && <Select label="Repartidor" value={form.driver_id} options={choices(data.drivers, 'Sin asignar', form.driver_id)}
          onChange={driver_id => patch({driver_id})} />}
        <div className="fxs-pair">
          <Select label="Franja" value={form.slot} options={{'': 'Sin franja', am: 'Mañana', pm: 'Tarde'}} onChange={slot => patch({slot})} />
          {input('schedule', 'Horario de entrega')}
        </div>
      </>}
    </section>
    <details className="fxs-card" open={edit || form.service !== 'pickup'}>
      <summary>Cliente y ubicación<ChevronDown size={16} /></summary>
      <div className="fxs-pair">{input('name', 'Nombre')}{input('phone', 'Teléfono', 'tel')}</div>
      <div className="fxs-pair">{input('city', 'Ciudad')}{input('district', 'Barrio')}</div>
      {input('address', 'Dirección')}{input('map', 'Enlace de ubicación')}
      <label>Referencias<textarea rows={2} value={form.reference} onChange={e => patch({reference: e.target.value})} /></label>
    </details>
    <details className="fxs-card" open={edit || !!form.reseller_id}>
      <summary>Revendedor y observaciones<ChevronDown size={16} /></summary>
      <Select label="Revendedor" value={form.reseller_id} options={choices(data.resellers, 'Venta directa', form.reseller_id)}
        onChange={reseller_id => patch({reseller_id, commission: reseller_id && !data.sale?.personal ? suggested : 0})} />
      {form.reseller_id && (data.sale?.personal ? <small>Compra personal del revendedor · Sin comisión</small> :
        <div className="fxs-pair fxs-bottom">
          <Money label="Comisión (Gs.)" value={form.commission} onChange={commission => patch({commission})} />
          <button type="button" onClick={() => patch({commission: suggested})}>Usar diferencia de {formatGs(suggested)}</button>
        </div>)}
      <label>Observaciones internas<textarea rows={2} value={form.admin_notes} onChange={e => patch({admin_notes: e.target.value})} /></label>
    </details>
  </>
}

function Settlement({ form, patch, data, totals }) {
  const { total, due, amount, charge, refund, financial, balance, inactive } = totals
  const amountInput = useRef(null)
  const money = charge || refund
  const selectedAction = inactive ? {save: actions.save, refund: actions.refund} : { ...actions }
  if (!form.paid) delete selectedAction.refund
  if (form.id) selectedAction.save = 'Guardar cambios sin cobrar'
  const selectAction = action => patch(actionFields(form, action))
  const tender = Number(form.cash_tendered_amount)
  return <>
    <section className="fxs-card">
      <div className="fxs-summary">
        <div><span>Total de la venta</span><strong>{formatGs(total)}</strong></div>
        {!!form.paid && <div><span>Ya cobrado</span><strong>{formatGs(form.paid)}</strong></div>}
        {!!form.paid && <div><span>{due < 0 ? 'A favor del cliente' : 'Por cobrar'}</span><strong>{formatGs(Math.abs(due))}</strong></div>}
      </div>
      {inactive && <div className="fxs-notice">
        <strong>{form.logistics === 'returned' ? 'Pedido devuelto' : 'Pedido cancelado'}</strong>
        <div>Para cobrar o entregar, recuperá el pedido.</div>
        <button type="button" onClick={() => patch({commercial: 'confirmed', logistics: 'unprepared', driver_id: '',
          action: 'save', priorCommercial: 'confirmed', priorLogistics: 'unprepared', amount: null})}>Recuperar pedido</button>
      </div>}
      <Select label="¿Qué querés hacer?" value={form.action} options={selectedAction} onChange={selectAction} />
      {form.action === 'save' && due > 0 && <button type="button" onClick={() => selectAction('collect')}>Cobrar saldo · {formatGs(due)}</button>}
      {due < 0 && !refund && <button type="button" onClick={() => selectAction('refund')}>Devolver {formatGs(-due)}</button>}
      <div className={money ? 'fxs-pair' : ''}>
        <Select label="Medio de pago" value={form.method} options={methods}
          onChange={method => patch({method, account_id: accountId(data, method), cash_tendered_amount: ''})} />
        {money && <Select label={refund ? 'Cuenta de origen' : 'Cuenta de cobro'} value={form.account_id}
          options={choices(paymentAccounts(data, form.method), 'Elegí cuenta', form.account_id)}
          onChange={account_id => patch({account_id})} />}
      </div>
      {money && <>
        <div className="fxs-pair fxs-bottom">
          <Money label={refund ? 'A devolver (Gs.)' : 'A cobrar (Gs.)'} value={form.amount ?? Math.max(0, due)}
            inputRef={amountInput} onChange={value => patch({amount: value})} />
          {charge && form.amount == null ? <button type="button" onClick={() => {
            patch({amount: '', cash_tendered_amount: ''})
            amountInput.current.focus()
          }}>Pago parcial</button> : !refund ? <button type="button" onClick={() => patch({ amount: null })}>Usar saldo</button> :
            <button type="button" onClick={() => patch({ amount: form.paid })}>Reintegro total</button>}
        </div>
        {charge && <small>Para un pago parcial, ingresá solo lo que cobrás ahora.</small>}
        {form.method === 'cash' && charge && <div className="fxs-pair fxs-bottom">
          <Money label="Recibido (opcional)" placeholder="Exacto" value={form.cash_tendered_amount}
            onChange={cash_tendered_amount => patch({cash_tendered_amount})} />
          {tender >= amount && !!tender && <div>Vuelto <b>{formatGs(tender - amount)}</b></div>}
        </div>}
        {form.method === 'transfer' && <label>Titular de la cuenta<input value={form.payer} onChange={e => patch({payer: e.target.value})} /></label>}
        {(form.method === 'transfer' || refund) && <label className="fxs-check fxs-verify">
          <input type="checkbox" checked={form.transferConfirmed} disabled={!amount}
            onChange={e => patch({transferConfirmed: e.target.checked})} />
          {refund ? 'Ya devolví al cliente ' : 'Verifiqué en la cuenta que ingresaron '}{formatGs(Math.abs(amount))}
        </label>}
      </>}
      <div className="fxs-status" aria-live="polite">
        <div><span>Estado financiero al guardar</span><strong>{financial}</strong></div>
        {!!balance && <div><span>{balance < 0 ? 'A favor del cliente' : 'Saldo pendiente'}</span><strong>{formatGs(Math.abs(balance))}</strong></div>}
      </div>
    </section>
    <section className="fxs-card">
      <div className="fxs-pair">
        <Select label="Estado comercial" value={form.commercial} options={commercial}
          onChange={value => patch({commercial: value})} />
        <Select label="Estado logístico" value={form.logistics} options={logistics}
          onChange={value => {
            const change = { logistics: value, priorLogistics: value }
            if (value === 'unprepared' || value === 'prepared') change.driver_id = ''
            if (value !== 'delivered' && ['deliver', 'both'].includes(form.action)) change.action = charge ? 'collect' : 'save'
            patch(change)
          }} />
      </div>
      {!inactive && <label className="fxs-check"><input type="checkbox" checked={form.invoice}
        onChange={e => patch({invoice: e.target.checked, prepareInvoice: false})} />El cliente solicita factura</label>}
      {!inactive && form.invoice && (balance !== 0 || form.logistics !== 'delivered'
        ? <small>Factura pendiente hasta completar el cobro y la entrega.</small>
        : <label className="fxs-check"><input type="checkbox" checked={form.prepareInvoice}
          onChange={e => patch({prepareInvoice: e.target.checked})} />{data.sale?.has_preview ? 'Ver factura de prueba' : 'Preparar factura de prueba al guardar'}</label>)}
    </section>
  </>
}

function SaleEditor({ data, mode, defaults, onSaved, busy, setBusy }) {
  const [form, setForm] = useState(() => initialForm(data, mode, defaults))
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState([])
  const [key] = useState(() => crypto.randomUUID())
  const inFlight = useRef(false)
  const totals = saleAmounts(form)
  const products = useMemo(() => new Map(data.products.map(p => [p.id, p])), [data.products])
  const props = { data, form, patch, totals, products, edit: mode === 'edit' }
  function patch(fields) {
    setWarnings([])
    setError('')
    setForm(previous => patchForm(previous, fields))
  }
  async function save() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    let result
    try {
      result = await saveFlexibleSale(key, salePayload(form, warnings.length > 0))
    } catch (e) {
      inFlight.current = false
      setBusy(false)
      if (e.warnings?.length) setWarnings(e.warnings)
      // Keep the same override and request key after an interrupted response.
      // A retry must be identical if the server already applied the movement.
      else setError(e.message || 'No se pudo guardar. Intentá de nuevo.')
      return
    }
    const pending = form.invoice && !totals.inactive && (Number(result.balance) !== 0 || form.logistics !== 'delivered')
    const saved = pending ? {...result, invoice_warning: 'Factura pendiente hasta completar el cobro y la entrega.'} : result
    onSaved(saved, form.invoice && form.prepareInvoice && !totals.inactive && !pending && !!result.number)
  }
  const action = form.action === 'save' ? (form.id ? 'Guardar cambios' : 'Registrar venta') : actions[form.action]
  return <>
    <fieldset className="fxs-body" disabled={busy}>
      <div className="fxs-column">
        {!!data.sale?.warnings?.length && <div className="fxs-notice">
          <strong>Pendiente de regularizar</strong>
          {data.sale.warnings.map((w, i) => <div key={i}>{w}</div>)}
        </div>}
        <Products {...props} />
        <Details {...props} />
      </div>
      <div className="fxs-column"><Settlement {...props} /></div>
    </fieldset>
    <footer className="fxs-footer">
      {error && <div role="alert" className="fxs-error">{error}</div>}
      {!!warnings.length && <div role="alert" className="fxs-notice">
        <strong><AlertTriangle size={16} /> Revisá antes de guardar</strong>
        {warnings.map((w, i) => <div key={i}>{w}</div>)}
      </div>}
      <div className="fxs-submit">
        <div><small>{totals.refund ? 'Reintegro' : totals.charge ? 'A cobrar ahora' : 'Total del pedido'}</small>
          <b>{formatGs(totals.charge || totals.refund ? Math.abs(totals.amount) : totals.total)}</b>
        </div>
        <button type="button" onClick={save} disabled={busy}><Check size={18} />
          {busy ? 'Guardando…' : warnings.length ? 'Continuar igualmente' : action}
        </button>
      </div>
    </footer>
  </>
}

function SaleDialog({ saleId, mode, defaults, close, onSaved }) {
  const ref = useRef(null)
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const dialog = ref.current
    const source = document.activeElement
    dialog.showModal()
    return () => { dialog.close(); source?.focus?.({ preventScroll: true }) }
  }, [])
  useEffect(() => {
    let active = true
    getFlexibleSale(saleId).then(result => {
      if (saleId && result.sale?.id !== saleId) throw new Error('No se pudo abrir este pedido.')
      if (active) setData(result)
    }).catch(error => { if (active) setLoadError(error.message || 'No se pudo cargar la venta.') })
    return () => { active = false }
  }, [saleId, attempt])
  return <dialog className="fxs" ref={ref} aria-label={headings[mode]}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}
    onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
    <header className="fxs-head">
      <div><h2>{headings[mode]}</h2>{data?.sale && <small>{orderCode(data.sale)}{data.sale.customer_name_snapshot && ' · ' + data.sale.customer_name_snapshot}</small>}</div>
      <button type="button" aria-label="Cerrar" disabled={busy} onClick={close}><X size={20} /></button>
    </header>
    {loadError ? <div className="fxs-message" role="alert">{loadError}
      <button type="button" onClick={() => { setLoadError(''); setAttempt(attempt + 1) }}>Reintentar</button>
    </div> : !data ? <div className="fxs-message" role="status">Cargando datos…</div> :
      <SaleEditor {...{ data, mode, defaults, onSaved, busy, setBusy }} />}
  </dialog>
}

function Select({ label, value, options, onChange }) {
  return <label>{label}
    <select value={value} onChange={e => onChange(e.target.value)}>
      {Object.entries(options).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
}

function choices(rows, empty, selected) {
  const options = Object.fromEntries((rows || []).map(row => [row.id, row.full_name || row.name]))
  if (selected && !(selected in options)) options[selected] = 'Selección actual (inactiva)'
  return { '': empty, ...options }
}

function Money({ label, value, onChange, inputRef, ...props }) {
  return <label>{label}<GuaraniInput ref={inputRef} value={value} onAmount={onChange} placeholder="0"
    onFocus={e => e.target.select()} {...props} /></label>
}

function stock(product) {
  return product.available ?? product.available_stock_quantity ?? product.stock_quantity
}

function Products({ form, data, products, patch }) {
  const search = useRef(null)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const term = query.trim()
  const results = useMemo(() => {
    if (!term) return []
    const exact = p => [p.sku, p.barcode].some(value => value != null && String(value).toLowerCase() === term.toLowerCase())
    return data.products.filter(p => matchesWords([p.name, p.model, p.sku, p.barcode].join(' '), term))
      .sort((a, b) => Number(exact(b)) - Number(exact(a))).slice(0, 8)
  }, [term, data.products])
  useEffect(() => { if (!form.id) search.current.focus({ preventScroll: true }) }, [form.id])
  function price(p) {
    if (data.sale?.is_wholesale) return p.trade_price || ''
    if (data.sale?.personal) return p.wholesale_price || ''
    if (form.reseller_id) return p.suggested_price || p.wholesale_price || ''
    return p.retail_price || p.suggested_price || ''
  }
  function edit(index, fields) {
    patch({items: form.items.map((item, i) => i === index ? {...item, ...fields} : item)})
  }
  function add(p) {
    const index = form.items.findIndex(i => i.product_id === p.id)
    if (index >= 0) edit(index, {quantity: Number(form.items[index].quantity) + 1})
    else patch({items: [...form.items, {product_id: p.id, name: p.name, sku: p.sku, quantity: 1, unit_sale_price: price(p)}]})
    setQuery('')
    setCursor(0)
    search.current.focus()
  }
  function navigate(e) {
    if (e.key === 'Escape' && query) { e.preventDefault(); setQuery('') }
    if (!results.length) return
    if (e.key === 'Enter') { e.preventDefault(); add(results[cursor]) }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
      setCursor(next)
      search.current.parentElement.querySelectorAll('button')[next]?.scrollIntoView({block: 'nearest'})
    }
  }
  return <section className="fxs-card">
    <h3>Productos <small>{form.items.reduce((n, item) => n + Number(item.quantity), 0)} ud.</small></h3>
    <div className="fxs-search">
      <Search size={17} aria-hidden="true" />
      <input ref={search} type="search" autoComplete="off" aria-label="Buscar producto"
        placeholder="Buscar por nombre, código o modelo" onKeyDown={navigate}
        value={query} onChange={e => { setQuery(e.target.value); setCursor(0) }} />
      {term && <div className="fxs-results">{results.length ? results.map((p, i) =>
        <button type="button" key={p.id} className={i === cursor ? 'fxs-match' : ''} onClick={() => add(p)}>
          <span>{p.name}<small>{[p.sku, p.model, stock(p) != null && 'Stock ' + stock(p)].filter(Boolean).join(' · ')}</small></span>
          <strong>{price(p) ? formatGs(price(p)) : 'Ingresar precio'}</strong><Plus size={15} />
        </button>) : <small>Sin coincidencias. Probá otro nombre o código.</small>}</div>}
    </div>
    {form.items.map((item, index) => {
      const product = products.get(item.product_id)
      const name = item.name || product?.name || 'Producto sin nombre'
      const available = product && stock(product)
      return <div className="fxs-item" key={item.product_id + '-' + index}>
        <div className="fxs-item-name"><div>{name}
          <small>{[item.sku || product?.sku, available != null && 'Stock ' + available].filter(Boolean).join(' · ')}</small>
        </div>
          <button type="button" aria-label={'Quitar ' + name}
            onClick={() => patch({items: form.items.filter((_, i) => i !== index)})}><Trash2 size={17} /></button>
        </div>
        <div className="fxs-line">
          <div><span>Cantidad</span><div className="fxs-counter">
            <button type="button" aria-label="Restar uno" disabled={item.quantity <= 1} onClick={() => edit(index, {quantity: Number(item.quantity) - 1})}><Minus size={14} /></button>
            <input aria-label={'Cantidad de ' + name} inputMode="numeric" value={item.quantity} onFocus={e => e.target.select()}
              onChange={e => { if (/^\d{0,7}$/.test(e.target.value)) edit(index, {quantity: e.target.value}) }} />
            <button type="button" aria-label="Sumar uno" onClick={() => edit(index, {quantity: Number(item.quantity) + 1})}><Plus size={14} /></button>
          </div></div>
          <Money label="Precio unitario" value={item.unit_sale_price} onChange={unit_sale_price => edit(index, {unit_sale_price})} />
          <strong>{formatGs(item.quantity * item.unit_sale_price)}</strong>
        </div>
      </div>
    })}
    <div className="fxs-pair">
      <Money label="Descuento (Gs.)" value={form.discount} onChange={discount => patch({discount})} />
      <Money label="Delivery (Gs.)" value={form.fee} onChange={fee => patch({fee})} />
    </div>
  </section>
}
