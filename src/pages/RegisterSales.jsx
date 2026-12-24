import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TicketTools } from './RegisterReceipt'
import { BillingDialog } from '../components/Billing'
import { FlexibleSale } from '../components/FlexibleSale'
import { supabase } from '../lib/supabase'
import { FullscreenButton } from '../components/FullscreenButton'
import { formatGs } from '../lib/utils'
import { saleCode } from '../lib/businessOperations'
import { formatDateTimePy } from '../lib/dateUtils'
import { findRegisterProducts, registerRpc as rpc } from '../lib/register'
import { checkoutProblem, stockMessage } from '../lib/registerCheckout'
import { PickupQueue, RegisterSeller } from './RegisterOrders'
import { Banknote, Barcode, Image as PhotoIcon, Package, ShoppingBag, Trash2 } from 'lucide-react'
import { GuaraniInput } from '../components/GuaraniInput'
import './register.css'

const channels = {
  counter: 'Cliente final · Minorista',
  wholesale: 'Mayorista',
  web: 'Minorista · origen web',
  pickup: 'Cobrar pedido existente',
}
const blank = {
  channel: 'counter',
  items: [],
  customer: '',
  buyer: '',
  seller: null,
  order: '',
  pickup: null,
  method: 'cash',
  tender: '',
  bank: '',
  payer: '',
  confirmedAt: '',
}

function readStored(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

export function hasRegisterDraft(sessionId) {
  const saved = readStored('camaraza.pos.' + sessionId)
  return Boolean(saved?.pending || saved?.draft?.items?.length || saved?.draft?.pickup)
}

export function ShiftTransfers({ sessionId }) {
  const [rows,setRows] = useState(null)
  const [error,setError] = useState('')
  const [opened,setOpened] = useState(false)
  useEffect(() => {
    let active=true
    setRows(null)
    setError('')
    if (opened) rpc('drawer_transfers',{p_session:sessionId}).then(data => {if(active) setRows(data)})
      .catch(reason => {if(active) setError(reason.message)})
    return () => {active=false}
  },[sessionId,opened])
  return <details className="shift-transfers" onToggle={event=>setOpened(event.currentTarget.open)}>
    <summary>Conciliar transferencias del turno</summary>
    {error ? <p role="alert">{error}</p> : rows === null ? <p>Cargando…</p> : <>
      <p>{rows.length} comprobantes · {formatGs(rows.reduce((sum,row)=>sum+Number(row.transfer_slip.amount),0))}</p>
      {rows.map(row=><p key={row.number}><b>Ticket {row.number}</b> · {row.transfer_slip.payer} · {row.transfer_slip.bank} · {row.transfer_slip.reference && <>{row.transfer_slip.reference} · </>}{formatGs(row.transfer_slip.amount)}</p>)}
    </>}
  </details>
}

function ProductPhoto({ item }) {
  const [failed, setFailed] = useState('')
  return <span className="register-photo">{item.main_image_url && failed !== item.main_image_url
    ? <img src={item.main_image_url} alt="" loading="lazy" onError={() => setFailed(item.main_image_url)} />
    : <PhotoIcon aria-hidden="true" size={21} />}</span>
}

export function RegisterTerminal({ turn, onRefresh, onBack, admin=false }) {
  const [locked, setLocked] = useState(false)
  const navigate = useNavigate()
  return <div className="cashier-workspace pos-terminal cam-workspace">
    <header>
      <div className="register-brand"><span className="register-mark"><ShoppingBag size={24}/></span><div><h1>Caja</h1><small>{turn.account} · Turno abierto</small></div></div>
      <div><button type="button" disabled={locked} title={locked?'Terminá la venta en curso antes de salir de Caja':'Crear un pedido de revendedor'}
        onClick={()=>navigate('/ventas-web?reventa=1')}>Ventas web</button>
        <FullscreenButton /><button type="button" disabled={locked} onClick={onBack}>Ver turno</button></div>
    </header>
    <RegisterSales key={turn.id} turn={turn} admin={admin} onRefresh={onRefresh} onLock={setLocked} />
  </div>
}

export function ClosedReceipts() {
  return <div className="pos-sale"><TicketTools/></div>
}

function PickupDetail({ order, units, disabled, remove, admin, onEdited }) {
  return <div className="pickup-detail">
    <div className="pickup-header">
      <div>
        <strong>{saleCode({sale_number:order.number})}</strong>
        <span>{order.customer || 'Cliente'} · {formatDateTimePy(order.ordered)}</span>
        {order.waiting && (admin ? <p className="register-admin-warning">Sin preparar. Podés cobrar o entregar ahora y dejar constancia del paso omitido.</p>
          : <strong>Sin preparar. Esperá que el local confirme el paquete.</strong>)}
      {order.personal&&<strong>Retira el revendedor · Cobrá solo la base. Sin comisión semanal.</strong>}
      {order.recipient&&<p>Retira {order.recipient}</p>}
      {order.kind==='RE' && <b className="pq-reseller">Reventa · {[order.reseller,order.seller_code].filter(Boolean).join(' · ')}</b>}
      </div>
      <div className="register-flex-actions">
        {admin && order.saleId && !disabled && <FlexibleSale saleId={order.saleId} label="Editar pedido" onSaved={onEdited}/>}
        <button type="button" disabled={disabled} onClick={remove}>Cambiar pedido</button>
      </div>
    </div>
    <div className="pickup-subhead">
      <h3>Productos para entregar</h3>
      <strong>{units} {units === 1 ? 'unidad' : 'unidades'}</strong>
    </div>
    <ul className="pickup-lines">
      {order.lines.map((line,index) => <li key={index}>
        <ProductPhoto item={line}/>
        <div>
          <strong>{line.name}</strong>
          {(line.model || line.sku) && <small>{[line.model && 'Modelo ' + line.model,line.sku && 'Código ' + line.sku].filter(Boolean).join(' · ')}</small>}
          {line.price != null && <small>{formatGs(line.price)} por unidad</small>}
        </div>
        <strong className="pickup-qty">{line.qty} {line.qty === 1 ? 'ud.' : 'uds.'}</strong>
        <span className="pickup-value">{formatGs(line.subtotal)}</span>
      </li>)}
    </ul>
    {order.delivery > 0 && <div className="pickup-subhead"><span>Envío</span><b>{formatGs(order.delivery)}</b></div>}
  </div>
}

async function pickupDetail(session, number, admin=false) {
  const order = await rpc('pos_lookup_order', {p_session:session, p_order:number})
  if (!order?.lines?.length || String(order.number) !== String(number)) {
    throw new Error('No se pudo verificar el detalle. Volvé a buscar el pedido.')
  }
  if (!admin) return order
  const {data,error}=await supabase.from('sales').select('id,flex_commercial').eq('sale_number',order.number).single()
  if (error) throw error
  if (!data?.id) throw Error('No se encontró la venta para este pedido.')
  return {...order,saleId:data.id,flexible:Boolean(data.flex_commercial)}
}

function samePickup(a,b) {
  const contents = order => JSON.stringify([order.revision,order.amount,order.customer,order.delivery,
    order.lines.map(line=>[line.name,line.model,line.sku,line.qty,line.price,line.subtotal])])
  return contents(a) === contents(b)
}

function UnitPrice({line, resale, disabled, onChange, scanner}) {
  const original = line.catalogPrice ?? line.price
  const changed = Number(line.price) !== Number(original)
  const invalid = !(Number(line.price) > 0) || (resale && Number(line.price) < line.base)
  return <div className="rs-price">
    <label>{resale ? 'Precio acordado por unidad' : 'Precio por unidad'} (Gs.)
      <GuaraniInput disabled={disabled} value={String(line.price ?? '').replace(/\.0+$/, '')} aria-invalid={invalid}
        aria-label={(resale ? 'Precio acordado de ' : 'Precio por unidad de ')+line.name}
        onFocus={e=>e.currentTarget.select()} onAmount={onChange}
        onKeyUp={e=>{if(e.key==='Enter' && !invalid) scanner.current?.focus()}}/>
    </label>
    {resale && <small className={invalid?'rs-error':''}>Precio mínimo {formatGs(line.base)}</small>}
    {!resale && invalid && <small className="rs-error">Ingresá un precio mayor a cero.</small>}
    {!resale && Number(original) === 0 && <small>Precio manual solo para esta venta.</small>}
    {changed && original > 0 && <button className="rs-restore" type="button" disabled={disabled}
      onClick={()=>onChange(original)}>Restablecer {formatGs(original)}</button>}
  </div>
}

export function RegisterSales({ turn, onRefresh, onLock, admin=false }) {
  const storageKey = 'camaraza.pos.' + turn.id
  const [draft, setDraft] = useState(() => {
    const saved = readStored(storageKey)
    if (turn.order && !hasRegisterDraft(turn.id)) return { ...blank, channel: 'pickup', order: turn.order }
    return { ...blank, ...saved?.draft }
  })
  const [lastAdded, setLastAdded] = useState(null)
  const [previousDraft] = useState(Boolean(turn.order && hasRegisterDraft(turn.id)))
  const resale = draft.channel === 'reseller'
  const browsing = draft.channel === 'pickup' && !draft.pickup
  const [queueVersion, refreshQueue] = useState(0)
  const [pending, setPending] = useState(() => readStored(storageKey)?.pending || null)
  const [term, setTerm] = useState(''),
    [results, setResults] = useState([])
  const [busy, setBusy] = useState(false),
    [reading, setReading] = useState(0),
    [notice, setNotice] = useState('')
  const [paymentError, setPaymentError] = useState(null)
  const [ticket, setTicket] = useState(null)
  const [billingNumber, showBilling] = useState(null)
  const input = useRef(null),
    queue = useRef(Promise.resolve()),
    running = useRef(false)
  const total =
    draft.channel === 'pickup'
      ? Number(draft.pickup?.amount || 0)
      : draft.items.reduce((sum, l) => sum + l.qty * l.price, 0)
  const units = (draft.pickup?.lines || draft.items).reduce((sum,item)=>sum + Number(item.qty || 0),0)
  const bank = draft.method === 'transfer' ? total : draft.method === 'mixed' ? Number(draft.bank) : 0
  const confirmed = Boolean(draft.confirmedAt && draft.confirmedAmount === bank)
  const cash = total - bank
  const tender = cash > 0 ? Number(draft.tender) : 0
  const tenderInput = useRef(null)
  useEffect(() => {
    if (ticket && !busy) input.current?.focus({preventScroll:true})
  },[ticket,busy])
  useEffect(() => {
    function focusField(event) {
      if (document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const target = event.key === 'F2' ? input.current : event.key === 'F4' ? tenderInput.current : null
      if (!target || target.disabled) return
      event.preventDefault()
      target.focus()
      target.select()
    }
    window.addEventListener('keydown', focusField)
    return () => window.removeEventListener('keydown', focusField)
  }, [])
  // On a direct link or restored pickup, verify the current lines before allowing payment.
  const [initialOrder] = useState(() => {
    if (pending || draft.channel !== 'pickup') return null
    return draft.pickup?.number || (/^[1-9][0-9]{0,15}$/.test(turn.order || '') ? turn.order : null)
  })
  const [restoring,setRestoring] = useState(Boolean(initialOrder))
  const frozen = busy || Boolean(pending) || restoring
  const canUseCart = admin && draft.channel==='counter'
  const lowStock = canUseCart && draft.items.some(line=>line.available!=null && line.qty>line.available)
  const adminPickup = admin && draft.channel==='pickup' && draft.pickup?.saleId
  const lookupVersion = useRef(0)
  const inputRevision = useRef(0)
  const [searchState, setSearchState] = useState('')
  const [highlight, setHighlight] = useState(-1)
  useEffect(() => {
    let active = true
    const version = ++lookupVersion.current
    const query = term.trim()
    setResults([])
    setHighlight(-1)
    setSearchState('')
    if (frozen || draft.channel === 'pickup' || query.length < 2) return
    const timer = setTimeout(async () => {
      try {
        const rows = await findRegisterProducts({p_session:turn.id,p_channel:draft.channel,p_term:query,p_scan:false})
        if (!active || version !== lookupVersion.current) return
        setResults(rows)
        setSearchState(rows.length ? '' : 'Sin coincidencias para este tipo de venta. Revisá el código o buscá por nombre.')
      } catch (error) {
        if (active && version === lookupVersion.current) setSearchState(error.message)
      }
    }, 240)
    return () => { active = false; clearTimeout(timer) }
  }, [term, draft.channel, turn.id, frozen])

  useEffect(() => {
    onLock(frozen || reading > 0 || draft.items.length > 0 || Boolean(draft.pickup))
    return () => onLock(false)
  }, [frozen, reading, draft.items.length, draft.pickup, onLock])
  useEffect(() => {
    if (!pending) {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ draft }))
      } catch {
        /* cobro verifica persistencia antes de enviar */
      }
    }
  }, [draft, pending, storageKey])
  // Older drafts predate product thumbnails. Only enrich their display, keeping the quoted prices.
  useEffect(() => {
    let active = true
    const saved = readStored(storageKey)?.draft
    const missing = (saved?.items || []).filter(item => item.code && item.main_image_url === undefined)
    async function loadPhotos() {
      for (const item of missing) {
        if (!active) return
        try {
          const rows = await findRegisterProducts({p_session:turn.id,p_channel:saved.channel,p_term:item.code,p_scan:true})
          const match = rows.find(row => row.product_id === item.product_id)
          if (active && match) setDraft(previous => ({ ...previous, items:previous.items.map(line => line.product_id === item.product_id ? {...line,main_image_url:match.main_image_url} : line) }))
        } catch { /* The draft remains usable if the photo cannot be loaded. */ }
      }
    }
    loadPhotos()
    return () => { active = false }
  }, [storageKey, turn.id])
  useEffect(() => {
    if (!initialOrder) return
    let active = true
    pickupDetail(turn.id,initialOrder,admin)
      .then(order=>{
        if (!active) return
        setDraft(previous => previous.pickup?.lines && samePickup(previous.pickup,order)
          ? {...previous,pickup:order}
          : {...blank,channel:'pickup',order:previous.order,pickup:order})
      })
      .catch(error=>{
        if (!active) return
        setDraft({...blank,channel:'pickup',order:initialOrder})
        setNotice(admin ? 'Buscamos el pedido en todas las ventas para que puedas revisar su estado y saldo.' : error.message)
      })
      .finally(()=>{if (active) setRestoring(false)})
    return ()=>{active=false}
  },[initialOrder,turn.id,admin])
  function changeChannel(channel) {
    inputRevision.current++
    setDraft({ ...blank, channel })
    setResults([])
    setTerm('')
    setNotice('')
    setTicket(null)
  }
  function field(k, v) {
    setDraft((d) => ({ ...d, ...(['method','bank','payer','seller','customer'].includes(k) ? {confirmedAt:''} : {}), [k]: v }))
  }
  function setPrice(productId, price) {
    setDraft(d=>({...d, confirmedAt:'', items:d.items.map(line=>line.product_id===productId
      ? {...line, catalogPrice:line.catalogPrice ?? line.price, price} : line)}))
  }
  function add(product) {
    if (!canUseCart && product.available != null && product.available <= 0) {
      setNotice(product.name + ' · Sin stock disponible. Revisá las reservas en Inventario.')
      return
    }
    setNotice('')
    setDraft((d) => {
      const found = d.items.find((i) => i.product_id === product.product_id)
      return {
        ...d,
        confirmedAt: '',
        items: found
          ? d.items.map((i) => (i === found ? { ...i, available: product.available, qty: Number(i.qty) + 1 } : i))
          : [...d.items, { ...product, qty: 1, ...(d.channel === 'counter' && Number(product.price) === 0 ? { price: '', catalogPrice: 0 } : {}) }],
      }
    })
    setLastAdded(product.product_id)
    setTicket(null)
    setResults([])
    input.current?.focus()
  }
  function selectResult(product) {
    inputRevision.current++
    lookupVersion.current++
    setTerm('')
    setHighlight(-1)
    setSearchState('')
    add(product)
  }
  function search(event) {
    event.preventDefault()
    const value = term.trim()
    if (!value || frozen) return
    if (highlight >= 0 && results[highlight]) { selectResult(results[highlight]); return }
    const channel = draft.channel
    lookupVersion.current++
    const sequence = ++inputRevision.current
    setTerm('')
    setReading(n => n + 1)
    setNotice('')
    queue.current = queue.current.then(async () => {
      const args = {p_session:turn.id,p_channel:channel,p_term:value}
      const exact = await findRegisterProducts({...args,p_scan:true})
      if (exact.length === 1) { add(exact[0]); return }
      const matches = exact.length ? exact : await findRegisterProducts({...args,p_scan:false})
      if (sequence !== inputRevision.current) return
      setResults(matches)
      setHighlight(-1)
      setNotice(matches.length ? 'Elegí el producto para agregarlo.' : 'Sin coincidencias para «' + value + '».')
    }).catch(error => setNotice(error.message)).finally(() => setReading(n => n - 1))
  }
  const [verifiedSeller,verifySeller]=useState(null)
  function choosePickup(pickup) {
    verifySeller(null)
    setDraft({...blank,channel:'pickup',pickup})
  }
  async function lookup(number) {
    if (frozen) return
    setBusy(true)
    setNotice('')
    try {
      choosePickup(await pickupDetail(turn.id,number,admin))
    } catch (e) {
      refreshQueue(v=>v+1)
      if (admin) setDraft({...blank,channel:'pickup',order:number})
      setNotice(admin ? 'Revisá el saldo y la entrega en el detalle actualizado del pedido.' : e.message)
    } finally {
      setBusy(false)
    }
  }
  async function send(request) {
    if (running.current) return
    running.current = true
    setPaymentError(null)
    setBusy(true)
    setNotice('')
    try {
      // Never preflight retries: the original charge may already have completed.
      if (draft.pickup && !pending) {
        const verified = await pickupDetail(turn.id,draft.pickup.number,admin)
        if (!samePickup(draft.pickup,verified)) {
          choosePickup(verified)
          setNotice('El pedido cambió. Revisá los productos y el total antes de volver a cobrar.')
          return
        }
      }
      localStorage.setItem(storageKey, JSON.stringify({ draft, pending: request }))
      setPending(request)
      const result = await rpc('pos_checkout', request)
      localStorage.removeItem(storageKey)
      setDraft(blank)
      setPending(null)
      setTicket(result)
      if (draft.openBilling) showBilling(result.number)
      setNotice('')
      try {
        await onRefresh()
      } catch {
        setNotice(
          'Venta cobrada. El ticket está listo. Actualizá la página para ver el saldo del turno.',
        )
      }
    } catch (e) {
      // A SQL error confirms rollback. Network failures keep exactly the same key and payload for retry.
      if (/^[A-Z0-9]{5}$/.test(e.code || '')) {
        localStorage.setItem(storageKey, JSON.stringify({ draft }))
        setPending(null)
      }
      const message = e.message || 'Reintentá este mismo cobro para recuperar el resultado.'
      setPaymentError({ draft, message: /stock insuficiente/i.test(message) ? message + ' Revisá la cantidad o volvé a agregar el producto.' : message })
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  function checkout(e) {
    e.preventDefault()
    // Forms opened in a portal (for instance the invoice) must never submit Caja.
    if (e.target!==e.currentTarget || frozen || reading || !valid || useAlternative) return
    const body = {
      channel: draft.channel,
      customer: draft.customer,
      buyer: draft.buyer,
      order: draft.pickup?.number,
      ...(draft.pickup?.personal?{sellerVerified:verifiedSeller===draft.pickup.revision}:{}),
      ...(draft.pickup?.revision ? {pickupRevision:draft.pickup.revision} : {}),
      ...(resale ? {reseller:draft.seller.id} : {}),
      expected: total,
      bank,
      tender,
      ...(bank > 0 ? {payer:draft.payer.trim(),confirmed_at:draft.confirmedAt} : {}),
      items: draft.items.map((l, ord) => ({ id: l.product_id, qty: l.qty, quoted: Number(l.price), ord,
        ...(resale ? {base:l.base} : l.catalogPrice != null && Number(l.price)!==Number(l.catalogPrice)
          ? {catalog_price:Number(l.catalogPrice)} : {}) })),
    }
    send({ p_session: turn.id, p_key: crypto.randomUUID(), p_body: body })
  }
  const problem = checkoutProblem(draft, { total, cash, bank, tender, confirmed, verifiedSeller })
  const valid = !problem
  const showFlex = admin && !frozen && !reading
  const useAlternative = (adminPickup && (draft.pickup.waiting || draft.pickup.flexible)) || lowStock
  const paymentDefaults={
    payment_method:draft.method==='cash'?'cash':'transfer',
    financial_account_id:draft.method==='cash'?turn.accountId:undefined,
    holder:draft.payer?.trim() || '',
    transfer_confirmed:bank>0 && confirmed,
    confirmed_amount:confirmed ? bank : undefined,
    cash_tendered_amount:tender || undefined,
    expected_total:total,
    invoice:Boolean(draft.openBilling),
  }
  const cartDefaults=canUseCart && draft.items.length ? {
    ...paymentDefaults,
    items:draft.items.map(line=>({product_id:line.product_id,quantity:line.qty,unit_sale_price:Number(line.price),product_name_snapshot:line.name})),
    customer_name:draft.customer,
    action:draft.method==='mixed'?'collect':'both',
    payment_amount:draft.method==='mixed'?bank:undefined,
  } : {financial_account_id:turn.accountId}
  function afterFlexible(result, source) {
    const code=saleCode({sale_number:result.number})
    if(source==='cart' || source==='pickup') {
      try { localStorage.removeItem(storageKey) } catch { /* The server has already saved the operation. */ }
      verifySeller(null)
      setDraft(source==='pickup' || Number(result.balance)>0 ? {...blank,channel:'pickup',order:String(result.number)} : blank)
      setTerm('')
      setResults([])
    }
    setTicket(null)
    setPaymentError(null)
    refreshQueue(v=>v+1)
    setNotice(code + ' guardado.' + (result.invoice_warning?' La factura quedó pendiente.':''))
    onRefresh()
  }
  return (
    <div className="pos-sale">
      <div className="pos-heading">
        <h2>{draft.items.length || draft.pickup ? 'Venta en curso' : 'Punto de venta'}</h2>
        {showFlex && <FlexibleSale label="+ Venta rápida" className="primary-button" defaults={cartDefaults}
          onSaved={result=>afterFlexible(result,canUseCart?'cart':'separate')}/>}
        <TicketTools payment={ticket} disabled={frozen || reading > 0}/>
        {billingNumber && <BillingDialog number={billingNumber} close={()=>showBilling(null)}/>}
      </div>
      {previousDraft && turn.order && (draft.items.length>0 || (draft.pickup && String(draft.pickup.number)!==turn.order)) &&
        <p role="status" className="pos-notice">Conservamos la venta en curso. Al terminar, buscá el pedido #{turn.order} en «Cobrar pedido».</p>}
      {notice && (
        <p role="status" className="pos-notice">
          {notice}
        </p>
      )}
      <div className={'pos-columns'+(browsing?' pos-browse':'')}>
        <section>
          <div className="register-switch" aria-label="Operación">
            {[['counter','Venta de mostrador'],['pickup','Cobrar pedido'],['reseller','Cliente de revendedor']].map(([id,label]) =>
              <button key={id} type="button" aria-pressed={id==='counter' ? !resale && draft.channel!=='pickup' : draft.channel===id}
                disabled={frozen || reading > 0 || draft.items.length > 0 || Boolean(draft.pickup)}
                onClick={() => changeChannel(id)}>{label}</button>)}
          </div>
          {resale && <RegisterSeller seller={draft.seller} select={seller=>field('seller',seller)}
            customer={draft.customer} changeCustomer={name=>field('customer',name)} disabled={frozen||reading>0}
            hasItems={draft.items.length>0} toOrders={()=>changeChannel('pickup')}/>}
          {!resale && draft.channel !== 'pickup' && <label>
            Tarifa de venta
            <select
              value={draft.channel}
              disabled={frozen || reading > 0 || draft.items.length > 0 || Boolean(draft.pickup)}
              onChange={(e) => {
                changeChannel(e.target.value)
              }}
            >
              {Object.entries(channels).filter(([key]) => key !== 'pickup').map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>}
          {draft.channel === 'pickup' ? (
            <>
              {restoring ? <p role="status">Verificando productos…</p> :
                draft.pickup?.lines?.length ? <><PickupDetail order={draft.pickup} units={units} disabled={frozen} admin={admin}
                  onEdited={async result=>{afterFlexible(result,'pickup');await lookup(result.number)}}
                  remove={()=>{choosePickup(null);setNotice('')}}/>{draft.pickup.personal&&<label className="checkbox-label"><input type="checkbox" checked={verifiedSeller===draft.pickup.revision} onChange={e=>verifySeller(e.target.checked?draft.pickup.revision:null)}/>Verifiqué que retira el revendedor indicado</label>}</> :
                <PickupQueue key={queueVersion} session={turn.id} input={input} disabled={frozen} choose={lookup}
                  admin={admin} accountId={turn.accountId} initialOrder={draft.order}
                  onSaved={result=>afterFlexible(result,'pickup')}/>}
            </>
          ) : (
            <>
              {draft.channel === 'web' && (
                <p>
                  Usá esta opción para consultas web pendientes de registrar. Si ya existe un pedido,
                  elegí «Cobrar pedido».
                </p>
              )}
              <form className="pos-scan" onSubmit={search}>
                <label>
                  <span>Producto o código de barras <kbd aria-hidden="true" className="register-work-key">F2</kbd></span>
                  <input autoFocus autoComplete="off" ref={input} disabled={frozen} value={term} maxLength={100}
                    placeholder="Escaneá o buscá por nombre"
                    role="combobox" aria-controls="pos-products" aria-autocomplete="list" aria-expanded={results.length > 0}
                    aria-activedescendant={highlight >= 0 ? 'pos-match-' + highlight : undefined}
                    onChange={event => { setTicket(null); inputRevision.current++; lookupVersion.current++; setResults([]); setHighlight(-1); setTerm(event.target.value) }}
                    onKeyDown={event => {
                      if (event.key === 'Escape') { inputRevision.current++; lookupVersion.current++; setResults([]); setHighlight(-1); setTerm('') }
                      if (results.length && ['ArrowDown','ArrowUp'].includes(event.key)) {
                        event.preventDefault()
                        setHighlight(i => (i + (event.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + results.length) % results.length)
                      }
                    }} />
                </label><button disabled={frozen}>Buscar</button>
              </form>
              {searchState && <p role="status">{searchState}</p>}
              <div id="pos-products" role="listbox" className="register-results" aria-label="Productos encontrados">
                {results.map((product, index) => <button type="button" role="option" id={'pos-match-' + index} aria-selected={highlight === index}
                  disabled={frozen || (!canUseCart && product.available != null && product.available <= 0)} key={product.product_id} onClick={() => selectResult(product)}>
                  <ProductPhoto item={product}/>
                  <span><strong>{product.name}</strong><small>{[product.code, stockMessage(product)].filter(Boolean).join(' · ')}</small></span>
                  <b>{product.price > 0 ? formatGs(product.price) : 'Ingresar precio'}</b>
                </button>)}
              </div>
              <table className="rs-cart">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th>Cant.</th>
                    <th>Subtotal</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {draft.items.map((l) => (
                    <tr key={l.product_id} className={lastAdded === l.product_id ? 'register-last-added' : undefined}>
                      <td><div className="register-product"><ProductPhoto item={l} /><div><b>{l.name}</b>
                        {l.available != null && <small className={l.qty > l.available ? 'rs-error' : ''}>
                          {stockMessage(l)} al agregar
                        </small>}
                        <UnitPrice line={l} resale={resale} disabled={frozen} scanner={input}
                          onChange={price=>setPrice(l.product_id,price)}/></div></div>
                      </td>
                      <td>
                        <input
                          aria-label={'Cantidad de ' + l.name}
                          type="number"
                          min="1"
                          max="9999"
                          aria-invalid={l.qty === '' || (!canUseCart && l.available != null && l.qty > l.available)}
                          onFocus={e => e.currentTarget.select()}
                          disabled={frozen}
                          value={l.qty}
                          onChange={(e) => {
                            const qty = e.target.value === '' ? '' : Number(e.target.value)
                            if (qty === '' || (Number.isInteger(qty) && qty > 0 && qty <= 9999))
                              setDraft((d) => ({
                                ...d,
                                confirmedAt: '',
                                items: d.items.map((x) =>
                                  x.product_id === l.product_id ? { ...x, qty } : x,
                                ),
                              }))
                          }}
                        />
                      </td>
                      <td>{formatGs(l.price * l.qty)}</td>
                      <td>
                        <button
                          disabled={frozen}
                          aria-label={'Quitar ' + l.name}
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              confirmedAt: '',
                              items: d.items.filter((x) => x.product_id !== l.product_id),
                            }))
                          }
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!draft.items.length && <div className="register-empty"><Barcode size={38} strokeWidth={1.4}/><strong>Escaneá el primer producto</strong><span>También podés buscar por nombre o SKU.</span></div>}
            </>
          )}
        </section>
        {!browsing && <section>
          <form onSubmit={checkout} className="pos-payment">
            <div className="register-total"><span><Banknote size={20} /> Total a cobrar</span><h2>{formatGs(total)}</h2>{(draft.channel !== 'pickup' || !!draft.pickup) && <small><Package size={14} /> {units} {units === 1 ? 'unidad' : 'unidades'}</small>}</div>
            {draft.channel === 'wholesale' ? (
              <label>
                Correo de la cuenta mayorista
                <input
                  type="email"
                  required
                  disabled={frozen}
                  value={draft.buyer}
                  onChange={(e) => field('buyer', e.target.value)}
                />
              </label>
            ) : (
              !resale && draft.channel !== 'pickup' && (
                <details className="register-customer"><summary>{draft.customer || 'Agregar nombre del cliente'}</summary><label>
                  Nombre del cliente (opcional)
                  <input
                    maxLength="180"
                    disabled={frozen}
                    value={draft.customer}
                    onChange={(e) => field('customer', e.target.value)}
                    placeholder="Consumidor final"
                  />
                </label></details>
              )
            )}
            {resale && <div className="rs-summary">
              <strong>{draft.seller ? 'Reventa · '+draft.seller.name : 'Elegí el revendedor'}</strong>
              <span>{draft.customer.trim() || 'Ingresá el nombre del cliente'}</span>
              {draft.items.some(l=>Number(l.price)<l.base) && <span role="alert" className="rs-error">Revisá el precio mínimo de cada producto.</span>}
            </div>}
            <label>
              Medio de pago
              <select
                disabled={frozen}
                value={draft.method}
                onChange={(e) => field('method', e.target.value)}
              >
                <option value="cash">Efectivo</option>
                <option value="transfer">Transferencia</option>
                <option value="mixed">Efectivo + transferencia</option>
              </select>
            </label>
            {draft.method === 'mixed' && (
              <label>
                Importe por transferencia
                <GuaraniInput required disabled={frozen} value={draft.bank} onAmount={value => field('bank', value)} />
              </label>
            )}
            {draft.method !== 'cash' && (
              <fieldset className="pos-transfer-fields"><legend>Transferencia</legend>
              <label>Nombre del cliente o titular de la cuenta<input required disabled={frozen} maxLength={180} value={draft.payer} onChange={event=>field('payer',event.target.value)}/></label>
              <label className="pos-bank-check"><input type="checkbox" disabled={frozen || !bank || !draft.payer.trim()} checked={confirmed} onChange={event => { const at = event.target.checked ? new Date().toISOString() : ''; setDraft(d => ({...d, confirmedAt:at, confirmedAmount:bank})) }}/>Administración confirmó la recepción de {formatGs(bank)}</label>
              </fieldset>
            )}
            {draft.method !== 'transfer' && (
              <>
                <label>
                  <span>Efectivo recibido <kbd aria-hidden="true" className="register-work-key">F4</kbd></span>
                  <GuaraniInput ref={tenderInput} required placeholder="0" disabled={frozen} value={draft.tender} onAmount={value => field('tender', value)} />
                </label>
                <div className="register-change"><span>{tender && tender < cash ? 'Falta recibir' : 'Vuelto'}</span><strong>{formatGs(tender && tender < cash ? cash - tender : Math.max(0, tender - cash))}</strong></div>
                {cash > 0 && <button className="register-exact" type="button" disabled={frozen} onClick={() => field('tender', String(cash))}>Recibí el importe exacto</button>}
              </>
            )}
            <label className="bill-check"><input type="checkbox" checked={Boolean(draft.openBilling)} disabled={frozen}
              onChange={e=>field('openBilling',e.target.checked)}/>Preparar factura de prueba después de cobrar</label>
            {paymentError?.draft === draft && <p className="register-problem" role="alert">{paymentError.message}</p>}
            {pending && !busy ? <>
              <p className="register-problem" role="status">El cobro quedó sin verificar. Comprobá el resultado antes de seguir.</p>
              <button type="button" className="primary-button" onClick={() => send(pending)}>
                Verificar o reintentar el mismo cobro
              </button>
            </> : <>
              <div id="checkout-hint" aria-live="polite">
                {!busy && !useAlternative && (problem || reading > 0 || restoring) && <p className="register-hint">
                  {restoring ? 'Verificando el pedido…' : reading > 0 ? 'Buscando producto…' : problem}
                </p>}
              </div>
              {draft.pickup?.waiting && !admin && <button type="button" disabled={frozen}
                onClick={() => lookup(draft.pickup.number)}>Actualizar pedido</button>}
              {showFlex && lowStock && <p className="register-admin-warning">Stock insuficiente. Podés guardar la venta y regularizar el inventario después.</p>}
              {showFlex && useAlternative && draft.method==='mixed' && <p className="register-admin-warning">
                Registrá primero la transferencia como pago parcial y después el saldo en efectivo con el mismo pedido.
              </p>}
              {showFlex && useAlternative && draft.pickup?.personal && verifiedSeller!==draft.pickup.revision ?
                <p className="register-hint">Verificá que retira el revendedor indicado antes de entregar.</p>
                : showFlex && useAlternative ? <FlexibleSale saleId={adminPickup || undefined} className="primary-button"
                  mode={adminPickup?'collect':'quick'}
                  label={draft.method==='mixed'?'Registrar transferencia parcial':'Cobrar y entregar · '+formatGs(total)}
                  defaults={{...(adminPickup?paymentDefaults:cartDefaults),action:draft.method==='mixed'?'collect':'both',
                    payment_amount:draft.method==='mixed'?bank:undefined}}
                  onSaved={result=>afterFlexible(result,adminPickup?'pickup':'cart')}/> : !useAlternative &&
              <button className="primary-button" aria-describedby="checkout-hint" disabled={!valid || frozen || reading > 0}>
                {busy ? 'Procesando…' : (draft.channel === 'pickup' ? 'Cobrar y entregar · ' : 'Cobrar ') + formatGs(total)}
              </button>}
              {showFlex && adminPickup && <div className="register-flex-actions">
                <FlexibleSale saleId={adminPickup} mode="collect" label="Cobrar sin entregar"
                  defaults={{...paymentDefaults,action:'collect',payment_amount:draft.method==='mixed'?bank:undefined}}
                  onSaved={result=>afterFlexible(result,'pickup')}/>
                {(!draft.pickup.personal || verifiedSeller===draft.pickup.revision) &&
                  <FlexibleSale saleId={adminPickup} mode="collect" label="Entregar sin cobrar"
                    defaults={{action:'deliver'}} onSaved={result=>afterFlexible(result,'pickup')}/>}
                <FlexibleSale saleId={adminPickup} mode="collect" label="Registrar pago parcial"
                  defaults={{...paymentDefaults,action:'collect',payment_amount:'',transfer_confirmed:false,confirmed_amount:undefined}}
                  onSaved={result=>afterFlexible(result,'pickup')}/>
              </div>}
            </>}
          </form>
        </section>}
      </div>
    </div>
  )
}
