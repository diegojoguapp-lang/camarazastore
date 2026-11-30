import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FullscreenButton } from '../components/FullscreenButton'
import { formatGs } from '../lib/utils'
import { supabase } from '../lib/supabase'
import './register.css'

const channels = {
  counter: 'Cliente final · Minorista',
  wholesale: 'Mayorista',
  web: 'Web',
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
  reference: '',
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

function PrintableReceipt({ ticket }) {
  return <>
    <Receipt ticket={ticket} />
    {createPortal(<div className="pos-paper"><Receipt ticket={ticket} /></div>, document.body)}
  </>
}

export function RegisterTerminal({ turn, onRefresh, onBack }) {
  const [locked, setLocked] = useState(false)
  return <div className="cashier-workspace pos-terminal">
    <header>
      <div><h1>Nueva venta</h1><small>{turn.account}</small></div>
      <div><FullscreenButton /><button type="button" disabled={locked} onClick={onBack}>Volver a Caja</button></div>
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
  const [draft, setDraft] = useState(() => ({ ...blank, ...readStored(storageKey)?.draft }))
  const [pending, setPending] = useState(() => readStored(storageKey)?.pending || null)
  const [term, setTerm] = useState(''),
    [results, setResults] = useState([]),
    [mode, setMode] = useState('scan')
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
  const bank = draft.method === 'transfer' ? total : draft.method === 'mixed' ? Number(draft.bank) : 0
  const cash = total - bank
  const tender = cash > 0 ? Number(draft.tender) : 0
  const frozen = busy || Boolean(pending)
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
  function field(k, v) {
    setDraft((d) => ({ ...d, [k]: v }))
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
    setTicket(null)
    setResults([])
    input.current?.focus()
  }
  function search(e) {
    e.preventDefault()
    const value = term.trim()
    if (!value || frozen) return
    setTerm('')
    setReading((n) => n + 1)
    setNotice('')
    queue.current = queue.current
      .then(async () => {
        const rows = await rpc('pos_find', {
          p_session: turn.id,
          p_channel: draft.channel,
          p_term: value,
          p_scan: mode === 'scan',
        })
        if (!rows.length) {
          setResults([])
          setNotice('Sin producto disponible con ese código o nombre para este canal.')
          return
        }
        if (rows.length === 1) {
          add(rows[0])
          return
        }
        setResults(rows)
        setNotice('Seleccioná el producto correcto.')
      })
      .catch((e) => setNotice(e.message))
      .finally(() => setReading((n) => n - 1))
  }
  async function lookup() {
    setBusy(true)
    setNotice('')
    try {
      const data = await rpc('pos_lookup_order', {
        p_session: turn.id,
        p_order: Number(draft.order.replace(/^PED-?/i, '')),
      })
      field('pickup', data)
    } catch (e) {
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
    if (frozen || reading || !total) return
    const body = {
      channel: draft.channel,
      customer: draft.customer,
      buyer: draft.buyer,
      order: draft.pickup?.number,
      expected: total,
      bank,
      tender,
      reference: draft.reference,
      items: draft.items.map((l, ord) => ({ id: l.product_id, qty: l.qty, quoted: l.price, ord })),
    }
    send({ p_session: turn.id, p_key: crypto.randomUUID(), p_body: body })
  }
  const valid =
    total > 0 &&
    cash >= 0 &&
    tender >= cash &&
    (draft.method !== 'mixed' || (cash > 0 && bank > 0)) &&
    (!bank || Boolean(draft.reference.trim())) &&
    (draft.channel !== 'wholesale' || Boolean(draft.buyer.trim()))
  return (
    <div className="pos-sale">
      <div className="pos-heading">
        <h2>Productos y cobro</h2>
        <button
          type="button"
          onClick={async () => {
            try {
              setHistory(await rpc('pos_receipts', {}))
              setNotice('Tickets recientes de tu usuario.')
            } catch (e) {
              setNotice(e.message)
            }
          }}
        >
          Tickets recientes
        </button>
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
          <label>
            Tipo de venta
            <select
              value={draft.channel}
              disabled={frozen || reading > 0 || draft.items.length > 0 || Boolean(draft.pickup)}
              onChange={(e) => {
                setDraft({ ...blank, channel: e.target.value })
                setResults([])
                setTerm('')
                setNotice('')
              }}
            >
              {Object.entries(channels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {draft.channel === 'pickup' ? (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  lookup()
                }}
              >
                <label>
                  Número de pedido
                  <input
                    required
                    disabled={frozen}
                    value={draft.order}
                    onChange={(e) => setDraft((d) => ({ ...d, order: e.target.value, pickup: null }))}
                  />
                </label>
                <button disabled={frozen}>Buscar pedido</button>
              </form>
              {draft.pickup && (
                <p>
                  {draft.pickup.product} · {formatGs(total)}{' '}
                  <button disabled={frozen} onClick={() => field('pickup', null)}>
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
                  elegí «Cobrar pedido existente».
                </p>
              )}
              <form className="pos-scan" onSubmit={search}>
                <label>
                  Entrada
                  <select
                    disabled={frozen || reading > 0}
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value)
                      input.current?.focus()
                    }}
                  >
                    <option value="scan">Lector de barras</option>
                    <option value="name">Buscar por nombre o SKU</option>
                  </select>
                </label>
                <label>
                  {mode === 'scan' ? 'Código de barras' : 'Producto'}
                  <input
                    autoFocus
                    autoComplete="off"
                    ref={input}
                    disabled={frozen}
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    placeholder={mode === 'scan' ? 'Escaneá el producto' : 'Nombre o código'}
                  />
                </label>
                <button disabled={frozen}>Buscar</button>
              </form>
              {results.map((p) => (
                <button disabled={frozen} key={p.product_id} onClick={() => add(p)}>
                  {p.name} · {formatGs(p.price)}
                </button>
              ))}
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
                    <tr key={l.product_id}>
                      <td>
                        {l.name}
                        <small>{formatGs(l.price)} por unidad</small>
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
                          Quitar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!draft.items.length && <p>Escaneá el primer producto.</p>}
            </>
          )}
        </section>
        <section>
          <form onSubmit={checkout} className="pos-payment">
            <h2>Total {formatGs(total)}</h2>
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
                <label>
                  Nombre del cliente (opcional)
                  <input
                    maxLength="180"
                    disabled={frozen}
                    value={draft.customer}
                    onChange={(e) => field('customer', e.target.value)}
                    placeholder="Consumidor final"
                  />
                </label>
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
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  disabled={frozen}
                  value={draft.bank}
                  onChange={(e) => field('bank', e.target.value)}
                />
              </label>
            )}
            {draft.method !== 'cash' && (
              <label>
                Referencia de transferencia acreditada
                <input
                  required
                  maxLength="120"
                  disabled={frozen}
                  value={draft.reference}
                  onChange={(e) => field('reference', e.target.value)}
                />
              </label>
            )}
            {draft.method !== 'transfer' && (
              <>
                <label>
                  Efectivo recibido
                  <input
                    type="number"
                    step="1"
                    min={Math.max(0, cash)}
                    required
                    disabled={frozen}
                    value={draft.tender}
                    onChange={(e) => field('tender', e.target.value)}
                  />
                </label>
                <strong>Vuelto · {formatGs(Math.max(0, tender - cash))}</strong>
              </>
            )}
            <button className="primary-button" disabled={!valid || frozen || reading > 0}>
              {busy ? 'Procesando…' : 'Confirmar cobro'}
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
