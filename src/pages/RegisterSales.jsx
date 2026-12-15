import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TicketTools } from './RegisterReceipt'
import { BillingDialog } from '../components/Billing'
import { FullscreenButton } from '../components/FullscreenButton'
import { formatGs } from '../lib/utils'
import { saleCode } from '../lib/businessOperations'
import { formatDateTimePy } from '../lib/dateUtils'
import { supabase } from '../lib/supabase'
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
  order: '',
  pickup: null,
  method: 'cash',
  tender: '',
  bank: '',
  payer: '',
  confirmedAt: '',
}

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data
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

export function RegisterTerminal({ turn, onRefresh, onBack }) {
  const [locked, setLocked] = useState(false)
  const navigate = useNavigate()
  return <div className="cashier-workspace pos-terminal cam-workspace">
    <header>
      <div className="register-brand"><span className="register-mark"><ShoppingBag size={24}/></span><div><h1>Caja</h1><small>{turn.account} · Turno abierto</small></div></div>
      <div><button type="button" disabled={locked} title={locked?'Terminá la venta en curso antes de salir de Caja':'Crear un pedido de revendedor'}
        onClick={()=>navigate('/ventas-web?reventa=1')}>Ventas web</button>
        <FullscreenButton /><button type="button" disabled={locked} onClick={onBack}>Ver turno</button></div>
    </header>
    <RegisterSales key={turn.id} turn={turn} onRefresh={onRefresh} onLock={setLocked} />
  </div>
}

export function ClosedReceipts() {
  return <div className="pos-sale"><TicketTools/></div>
}

function PickupDetail({ order, units, disabled, remove }) {
  return <div className="pickup-detail">
    <div className="pickup-header">
      <div>
        <strong>{saleCode({sale_number:order.number})}</strong>
        <span>{order.customer || 'Cliente'} · {formatDateTimePy(order.ordered)}</span>
      </div>
      <button type="button" disabled={disabled} onClick={remove}>Cambiar pedido</button>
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

async function pickupDetail(session, number) {
  const order = await rpc('pos_lookup_order', {p_session:session, p_order:number})
  if (!order?.lines?.length || String(order.number) !== String(number)) {
    throw new Error('No se pudo verificar el detalle. Volvé a buscar el pedido.')
  }
  return order
}

function samePickup(a,b) {
  const contents = order => JSON.stringify([order.amount,order.customer,order.delivery,
    order.lines.map(line=>[line.name,line.model,line.sku,line.qty,line.price,line.subtotal])])
  return contents(a) === contents(b)
}

export function RegisterSales({ turn, onRefresh, onLock }) {
  const storageKey = 'camaraza.pos.' + turn.id
  const [draft, setDraft] = useState(() => {
    const saved = readStored(storageKey)
    if (turn.order && !hasRegisterDraft(turn.id)) return { ...blank, channel: 'pickup', order: turn.order }
    return { ...blank, ...saved?.draft }
  })
  const [lastAdded, setLastAdded] = useState(null)
  const [previousDraft] = useState(Boolean(turn.order && hasRegisterDraft(turn.id)))
  const [pickupMatches, setPickupMatches] = useState([])
  const [pickupMode, setPickupMode] = useState(draft.pickupMode || (turn.order || draft.order ? 'order' : 'phone'))
  const [pending, setPending] = useState(() => readStored(storageKey)?.pending || null)
  const [term, setTerm] = useState(''),
    [results, setResults] = useState([])
  const [busy, setBusy] = useState(false),
    [reading, setReading] = useState(0),
    [notice, setNotice] = useState('')
  const [ticket, setTicket] = useState(null)
  const [billingNumber, showBilling] = useState(null)
  const input = useRef(null),
    queue = useRef(Promise.resolve()),
    running = useRef(false)
  const total =
    draft.channel === 'pickup'
      ? Number(draft.pickup?.amount || 0)
      : draft.items.reduce((sum, l) => sum + l.qty * l.price, 0)
  const units = (draft.pickup?.lines || draft.items).reduce((sum,item)=>sum + Number(item.qty),0)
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
        const rows = await rpc('pos_find_with_photo', {p_session:turn.id,p_channel:draft.channel,p_term:query,p_scan:false})
        if (!active || version !== lookupVersion.current) return
        setResults(rows)
        setSearchState(rows.length ? '' : 'Sin coincidencias.')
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
          const rows = await rpc('pos_find_with_photo', {p_session:turn.id,p_channel:saved.channel,p_term:item.code,p_scan:true})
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
    pickupDetail(turn.id,initialOrder)
      .then(order=>{
        if (!active) return
        setDraft(previous => previous.pickup?.lines && samePickup(previous.pickup,order)
          ? {...previous,pickup:order}
          : {...blank,channel:'pickup',order:previous.order,pickupMode:previous.pickupMode,pickup:order})
      })
      .catch(error=>{
        if (!active) return
        setDraft(previous=>({...blank,channel:'pickup',order:previous.order}))
        setNotice(error.message)
      })
      .finally(()=>{if (active) setRestoring(false)})
    return ()=>{active=false}
  },[initialOrder,turn.id])
  function changeChannel(channel) {
    inputRevision.current++
    setPickupMatches([])
    setDraft({ ...blank, channel })
    setResults([])
    setTerm('')
    setNotice('')
    setTicket(null)
  }
  function field(k, v) {
    setDraft((d) => ({ ...d, ...(['method','bank','payer'].includes(k) ? {confirmedAt:''} : {}), [k]: v }))
  }
  function add(product) {
    setDraft((d) => {
      const found = d.items.find((i) => i.product_id === product.product_id)
      return {
        ...d,
        items: found
          ? d.items.map((i) => (i === found ? { ...i, price: product.price, qty: i.qty + 1 } : i))
          : [...d.items, { ...product, qty: 1 }],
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
      const exact = await rpc('pos_find_with_photo', {...args,p_scan:true})
      if (exact.length === 1) { add(exact[0]); return }
      const matches = exact.length ? exact : await rpc('pos_find_with_photo', {...args,p_scan:false})
      if (sequence !== inputRevision.current) return
      setResults(matches)
      setHighlight(-1)
      setNotice(matches.length ? 'Elegí el producto para agregarlo.' : 'Sin coincidencias para «' + value + '».')
    }).catch(error => setNotice(error.message)).finally(() => setReading(n => n - 1))
  }
  function choosePickup(pickup) {
    setDraft({...blank,channel:'pickup',order:draft.order,pickupMode,pickup})
  }
  async function lookup(selectedNumber) {
    if (frozen) return
    setBusy(true)
    setNotice('')
    try {
      let number = selectedNumber
      if (!number) {
        const rows = await rpc('pos_find_pickups', {
          p_session:turn.id, p_term:String(draft.order).trim(), p_mode:pickupMode,
        })
        setPickupMatches(rows.length > 1 ? rows : [])
        if (!rows.length) setNotice('No hay retiros pendientes de cobro con ese dato.')
        if (rows.length !== 1) return
        number = rows[0].number
      }
      choosePickup(await pickupDetail(turn.id,number))
    } catch (e) {
      setPickupMatches([])
      choosePickup(null)
      setNotice(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function send(request) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setNotice('')
    try {
      // Never preflight retries: the original charge may already have completed.
      if (draft.pickup && !pending) {
        const verified = await pickupDetail(turn.id,draft.pickup.number)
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
      setPickupMatches([])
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
      setNotice(e.message || 'Reintentá este mismo cobro para recuperar el resultado.')
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  function checkout(e) {
    e.preventDefault()
    if (frozen || reading || !valid) return
    const body = {
      channel: draft.channel,
      customer: draft.customer,
      buyer: draft.buyer,
      order: draft.pickup?.number,
      expected: total,
      bank,
      tender,
      ...(bank > 0 ? {payer:draft.payer.trim(),confirmed_at:draft.confirmedAt} : {}),
      items: draft.items.map((l, ord) => ({ id: l.product_id, qty: l.qty, quoted: l.price, ord })),
    }
    send({ p_session: turn.id, p_key: crypto.randomUUID(), p_body: body })
  }
  const valid =
    total > 0 &&
    (draft.channel !== 'pickup' || Boolean(draft.pickup?.lines?.length)) &&
    cash >= 0 &&
    tender >= cash &&
    (draft.method !== 'mixed' || (cash > 0 && bank > 0)) &&
    (!bank || Boolean(draft.payer.trim() && confirmed)) &&
    (draft.channel !== 'wholesale' || Boolean(draft.buyer.trim()))
  return (
    <div className="pos-sale">
      <div className="pos-heading">
        <h2>{draft.items.length || draft.pickup ? 'Venta en curso' : 'Punto de venta'}</h2>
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
      {pending && (
        <button disabled={busy} type="button" className="primary-button" onClick={() => send(pending)}>
          Verificar o reintentar el mismo cobro
        </button>
      )}
      <div className="pos-columns">
        <section>
          <div className="register-switch" aria-label="Operación">
            {[['counter','Venta de mostrador'],['pickup','Cobrar pedido']].map(([id,label]) => <button key={id} type="button" aria-pressed={id === 'pickup' ? draft.channel === id : draft.channel !== 'pickup'} disabled={frozen || reading > 0 || draft.items.length > 0 || Boolean(draft.pickup)} onClick={() => changeChannel(id)}>{label}</button>)}
          </div>
          {draft.channel !== 'pickup' && <label>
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
                draft.pickup?.lines?.length ? <PickupDetail order={draft.pickup} units={units} disabled={frozen}
                  remove={()=>{choosePickup(null);setNotice('')}}/> :
                <form className="pickup-search" onSubmit={e=>{e.preventDefault();lookup()}}>
                <label>Buscar retiro por
                  <select disabled={frozen} value={pickupMode} onChange={e => {
                    setPickupMode(e.target.value); setPickupMatches([]); setNotice('')
                    setDraft({...blank, channel:'pickup'})
                  }}><option value="phone">Celular</option><option value="order">Número de pedido</option></select>
                </label>
                <label>
                  {pickupMode === 'phone' ? 'Celular completo del cliente' : 'Número de pedido'}
                  <input
                    ref={input}
                    type={pickupMode === 'phone' ? 'tel' : 'text'}
                    placeholder={pickupMode === 'phone' ? '09XX XXX XXX' : 'PED-000189'}
                    required
                    disabled={frozen}
                    value={draft.order}
                    onChange={(e) => {
                      setPickupMatches([]); setNotice('')
                      setDraft({...blank, channel:'pickup', pickupMode, order:e.target.value})
                    }}
                  />
                </label>
                <button disabled={frozen}>Buscar pedido</button>
              </form>}
              {!draft.pickup && pickupMatches.length > 0 && <div className="pickup-results" aria-label="Pedidos pendientes de retiro">
                {pickupMatches.map(row => <button type="button" key={row.number} disabled={frozen} onClick={() => lookup(row.number)}>
                  <strong>{saleCode({sale_number:row.number})} · {formatGs(row.amount)}</strong>
                  <span>{row.customer} · {row.product}</span><small>{formatDateTimePy(row.ordered)}</small>
                </button>)}
              </div>}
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
                    placeholder="Escaneá o escribí el nombre, por ejemplo auto a control"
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
                  disabled={frozen} key={product.product_id} onClick={() => selectResult(product)}>
                  <ProductPhoto item={product}/><span><strong>{product.name}</strong><small>{product.code}</small></span><b>{formatGs(product.price)}</b>
                </button>)}
              </div>
              <table>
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
                        <small>{formatGs(l.price)} por unidad</small></div></div>
                      </td>
                      <td>
                        <input
                          aria-label={'Cantidad de ' + l.name}
                          type="number"
                          min="1"
                          max="9999"
                          disabled={frozen}
                          value={l.qty}
                          onChange={(e) => {
                            const qty = Number(e.target.value)
                            if (Number.isInteger(qty) && qty > 0 && qty <= 9999)
                              setDraft((d) => ({
                                ...d,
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
        <section>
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
              draft.channel !== 'pickup' && (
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
            <button className="primary-button" disabled={!valid || frozen || reading > 0}>
              {busy ? 'Procesando…' : (draft.channel === 'pickup' ? 'Cobrar y entregar · ' : 'Cobrar ') + formatGs(total)}
            </button>
          </form>
        </section>
      </div>
    </div>
  )
}
