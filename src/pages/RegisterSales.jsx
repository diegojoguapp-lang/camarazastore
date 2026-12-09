import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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
export function Receipt({ ticket }) {
  const date = new Date(ticket.at)
  const zone = { timeZone: 'America/Asuncion' }
  const clientCode = ticket.client_code || ({ counter: 'MI', web: 'MI', wholesale: 'MA' })[ticket.channel]
  const units = ticket.lines.reduce((sum, line) => sum + Number(line.qty), 0)
  return (
    <article className="pos-ticket">
      <h2>CAMARAZA STORE</h2>
      <div className="ticket-title">COMPROBANTE DE VENTA<br />N.º {ticket.number}</div>
      {ticket.channel === 'pickup' && <div>Retiro · {saleCode({sale_number:ticket.number})}</div>}
      <div className="ticket-row"><span>{date.toLocaleDateString('es-PY', zone)}</span><span>{date.toLocaleTimeString('es-PY', { ...zone, hour: '2-digit', minute: '2-digit', hour12: false })}</span></div>
      <div className="ticket-row"><span>Caja: {ticket.register}</span>{clientCode && <span>Cliente: {clientCode}</span>}</div>
      <div className="ticket-items">{ticket.lines.map((line, i) => (
        <div key={i} className="ticket-item">
          <div>{line.name.trim()}</div>
          <div className="ticket-row"><span>{line.qty} {line.price != null ? '× ' + formatGs(line.price) : 'ud.'}</span><b>{formatGs(line.subtotal)}</b></div>
        </div>
      ))}</div>
      <div>Unidades: {units}</div>
      {ticket.delivery > 0 && <div className="ticket-row"><span>Envío</span><b>{formatGs(ticket.delivery)}</b></div>}
      <h3 className="ticket-row"><span>TOTAL</span><b>{formatGs(ticket.total)}</b></h3>
      <div>Pago: {ticket.bank > 0 ? (ticket.cash > 0 ? 'Mixto' : 'Transferencia') : 'Efectivo'}</div>
      {ticket.bank > 0 && <div className="ticket-row"><span>Transferencia</span><b>{formatGs(ticket.bank)}</b></div>}
      {ticket.cash > 0 && <>
        {ticket.bank > 0 && <div className="ticket-row"><span>Efectivo aplicado</span><b>{formatGs(ticket.cash)}</b></div>}
        <div className="ticket-row"><span>Recibido</span><b>{formatGs(ticket.tender)}</b></div>
        <h3 className="ticket-row"><span>Vuelto</span><b>{formatGs(ticket.change)}</b></h3>
      </>}
    </article>
  )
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

export function TransferSlip({ ticket }) {
  const slip = ticket.transfer_slip
  if (!slip) return null
  return <article className="pos-ticket transfer-slip">
    <h3>Control de transferencia</h3>
    <div>Ticket n.º {ticket.number}</div>
    <h3>Transferencia {formatGs(slip.amount)}</h3>
    <div>Al banco: {slip.bank}</div>
    <div>Hora recibida: {new Date(slip.at).toLocaleString('es-PY', {timeZone:'America/Asuncion',hour12:false})}</div>
    <div>De cliente: {slip.payer}</div>
    {slip.reference && <div>Referencia: {slip.reference}</div>}
    <div className="transfer-sign">Firma de quien confirmó la recepción</div>
  </article>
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

export function PrintableReceipt({ ticket }) {
  return <>
    <div><Receipt ticket={ticket} /><TransferSlip ticket={ticket}/></div>
    {createPortal(<div className="pos-paper"><Receipt ticket={ticket} /><TransferSlip ticket={ticket}/></div>, document.body)}
  </>
}

function ProductPhoto({ item }) {
  const [failed, setFailed] = useState('')
  return <span className="register-photo">{item.main_image_url && failed !== item.main_image_url
    ? <img src={item.main_image_url} alt="" loading="lazy" onError={() => setFailed(item.main_image_url)} />
    : <PhotoIcon aria-hidden="true" size={21} />}</span>
}

export function RegisterTerminal({ turn, onRefresh, onBack }) {
  const [locked, setLocked] = useState(false)
  return <div className="cashier-workspace pos-terminal cam-workspace">
    <header>
      <div className="register-brand"><span className="register-mark"><ShoppingBag size={24}/></span><div><h1>Caja</h1><small>{turn.account} · Turno abierto</small></div></div>
      <div><FullscreenButton /><button type="button" disabled={locked} onClick={onBack}>Ver turno</button></div>
    </header>
    <RegisterSales key={turn.id} turn={turn} onRefresh={onRefresh} onLock={setLocked} />
  </div>
}

export function ClosedReceipts() {
  const [number, setNumber] = useState(''),
    [rows, setRows] = useState([]),
    [ticket, setTicket] = useState(null),
    [notice, setNotice] = useState('')
  async function search(event) {
    event.preventDefault()
    try {
      const data = await rpc('pos_receipts', { p_number: number ? Number(number) : null })
      setRows(data)
      setTicket(null)
      setNotice(data.length ? '' : 'Sin tickets para esta búsqueda.')
    } catch (e) {
      setNotice(e.message)
    }
  }
  return (
    <div className="pos-sale">
      <form onSubmit={search}>
        <label>
          Mis tickets
          <input
            type="number"
            min="1"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            placeholder="Número opcional"
          />
        </label>
        <button>Buscar tickets</button>
      </form>
      {notice && <p role="status">{notice}</p>}
      <div className="pos-history">
        {rows.map((r) => (
          <button key={r.number} onClick={() => setTicket(r)}>
            Ticket {r.number} · {formatGs(r.total)}
          </button>
        ))}
      </div>
      {ticket && (
        <div className="pos-print">
          <PrintableReceipt ticket={ticket} />
          <button onClick={() => window.print()}>Reimprimir ticket</button>
        </div>
      )}
    </div>
  )
}

export function RegisterSales({ turn, onRefresh, onLock }) {
  const storageKey = 'camaraza.pos.' + turn.id
  const [draft, setDraft] = useState(() => {
    const saved = readStored(storageKey)
    if (turn.order && !hasRegisterDraft(turn.id)) return { ...blank, channel: 'pickup', order: turn.order }
    return { ...blank, ...saved?.draft }
  })
  const [lastAdded, setLastAdded] = useState(null)
  const [receiptNumber, setReceiptNumber] = useState('')
  const [pickupMatches, setPickupMatches] = useState([])
  const [pickupMode, setPickupMode] = useState(turn.order || draft.order ? 'order' : 'phone')
  const [pending, setPending] = useState(() => readStored(storageKey)?.pending || null)
  const [term, setTerm] = useState(''),
    [results, setResults] = useState([])
  const [busy, setBusy] = useState(false),
    [reading, setReading] = useState(0),
    [notice, setNotice] = useState('')
  const [ticket, setTicket] = useState(null),
    [history, setHistory] = useState([])
  const input = useRef(null),
    queue = useRef(Promise.resolve()),
    running = useRef(false)
  const total =
    draft.channel === 'pickup'
      ? Number(draft.pickup?.amount || 0)
      : draft.items.reduce((sum, l) => sum + l.qty * l.price, 0)
  const units = draft.items.reduce((sum, item) => sum + item.qty, 0)
  const bank = draft.method === 'transfer' ? total : draft.method === 'mixed' ? Number(draft.bank) : 0
  const confirmed = Boolean(draft.confirmedAt && draft.confirmedAmount === bank)
  const cash = total - bank
  const tender = cash > 0 ? Number(draft.tender) : 0
  const tenderInput = useRef(null)
  useEffect(() => {
    function focusField(event) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const target = event.key === 'F2' ? input.current : event.key === 'F4' ? tenderInput.current : null
      if (!target || target.disabled) return
      event.preventDefault()
      target.focus()
      target.select()
    }
    window.addEventListener('keydown', focusField)
    return () => window.removeEventListener('keydown', focusField)
  }, [])
  const frozen = busy || Boolean(pending)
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
    onLock(Boolean(pending) || busy || reading > 0 || draft.items.length > 0 || Boolean(draft.pickup))
    return () => onLock(false)
  }, [pending, busy, reading, draft.items.length, draft.pickup, onLock])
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
  async function lookup() {
    setBusy(true)
    setNotice('')
    try {
      const rows = await rpc('pos_find_pickups', {
        p_session: turn.id,
        p_term: String(draft.order).trim(), p_mode: pickupMode,
      })
      setPickupMatches(rows)
      if (pickupMode === 'order' && rows.length === 1) field('pickup', rows[0])
      else field('pickup', null)
      if (!rows.length) setNotice('No hay retiros pendientes de cobro con ese dato.')
    } catch (e) {
      setPickupMatches([])
      field('pickup', null)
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
      localStorage.setItem(storageKey, JSON.stringify({ draft, pending: request }))
      setPending(request)
      const result = await rpc('pos_checkout', request)
      localStorage.removeItem(storageKey)
      setDraft(blank)
      setPickupMatches([])
      setPending(null)
      setTicket(result)
      setHistory([])
      setNotice('Venta cobrada. El ticket está listo para imprimir.')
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
    cash >= 0 &&
    tender >= cash &&
    (draft.method !== 'mixed' || (cash > 0 && bank > 0)) &&
    (!bank || Boolean(draft.payer.trim() && confirmed)) &&
    (draft.channel !== 'wholesale' || Boolean(draft.buyer.trim()))
  return (
    <div className="pos-sale">
      <div className="pos-heading">
        <h2>{draft.items.length || draft.pickup ? 'Venta en curso' : 'Punto de venta'}</h2>
        <form className="pos-ticket-search" onSubmit={async event=>{
          event.preventDefault()
          try {
            const rows = await rpc('pos_receipts',{p_number:receiptNumber ? Number(receiptNumber) : null})
            setHistory(rows)
            setNotice(rows.length ? 'Elegí el ticket para reimprimirlo.' : 'Sin tickets para esta búsqueda.')
          } catch (error) {setNotice(error.message)}
        }}>
          <input aria-label="Número de ticket" placeholder="N.º de ticket" type="number" min="1" value={receiptNumber} onChange={e=>setReceiptNumber(e.target.value)}/>
          <button>{receiptNumber ? 'Buscar ticket' : 'Tickets recientes'}</button>
        </form>
      </div>
      {notice && (
        <p role="status" className="pos-notice">
          {notice}
        </p>
      )}
      {ticket && (
        <div className="pos-print">
          <PrintableReceipt ticket={ticket} />
          <div className="pos-ticket-actions">
            <button type="button" className="primary-button" onClick={() => window.print()}>Imprimir ticket</button>
            <button type="button" onClick={() => {
              setTicket(null)
              setHistory([])
              setNotice('')
              input.current?.focus()
            }}>Seguir escaneando</button>
          </div>
        </div>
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
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  lookup()
                }}
              >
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
                      setDraft({...blank, channel:'pickup', order:e.target.value})
                    }}
                  />
                </label>
                <button disabled={frozen}>Buscar pedido</button>
              </form>
              {!draft.pickup && pickupMatches.length > 0 && <div className="pickup-results" aria-label="Pedidos pendientes de retiro">
                {pickupMatches.map(row => <button type="button" key={row.number} disabled={frozen} onClick={() => field('pickup', row)}>
                  <strong>{saleCode({sale_number:row.number})} · {formatGs(row.amount)}</strong>
                  <span>{row.customer} · {row.product}</span><small>{formatDateTimePy(row.ordered)}</small>
                </button>)}
              </div>}
              {draft.pickup && (
                <p>
                  <strong>{saleCode({sale_number:draft.pickup.number})}</strong> · {draft.pickup.customer} · {draft.pickup.product} · {formatGs(total)}{' '}
                  <button disabled={frozen} onClick={() => setDraft({...blank, channel:'pickup', order:draft.order})}>
                    Quitar pedido
                  </button>
                </p>
              )}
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
                    onChange={event => { inputRevision.current++; lookupVersion.current++; setResults([]); setHighlight(-1); setTerm(event.target.value) }}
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
            <div className="register-total"><span><Banknote size={20} /> Total a cobrar</span><h2>{formatGs(total)}</h2>{draft.channel !== 'pickup' && <small><Package size={14} /> {units} {units === 1 ? 'unidad' : 'unidades'}</small>}</div>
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
            <button className="primary-button" disabled={!valid || frozen || reading > 0}>
              {busy ? 'Procesando…' : (draft.channel === 'pickup' ? 'Cobrar y entregar · ' : 'Cobrar ') + formatGs(total)}
            </button>
          </form>
        </section>
      </div>
      {history.length > 0 && (
        <div className="pos-history">
          {history.map((r) => (
            <button key={r.number} onClick={() => setTicket(r)}>
              Ticket {r.number} · {formatGs(r.total)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
