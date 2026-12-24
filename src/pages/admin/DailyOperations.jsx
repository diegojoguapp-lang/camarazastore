import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, CalendarDays, ChevronLeft, ChevronRight, CircleCheck,
  CircleDollarSign, PackageCheck, Plus, ReceiptText, RefreshCw, Search, SearchX, X
} from 'lucide-react'
import { getDailyOperations, operationRpc } from '../../lib/operationApi'
import { FlexibleSale } from '../../components/FlexibleSale'
import { updateSaleStatus } from '../../lib/adminSalesApi'
import { businessDate, orderCode, shiftDate } from '../../lib/operationDates'
import { customerName, dayTotals, filterOrders, groups, matchesGroup, orderAmounts } from '../../lib/dailyOrders'
import { formatGs } from '../../lib/utils'
import { formatDatePy } from '../../lib/dateUtils'
import { DailyOrderDetail, OrderBadge, OrderCustomerType, OrderProductPhoto, orderTime } from './DailyOrderDetail'
import './dailyOperations.css'

function DayPicker({ day, change, disabled }) {
  const label = formatDatePy(day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replaceAll('.', '')
  return <div className="day-date">
    <button aria-label="Día anterior" disabled={disabled || day === '0001-01-01'} onClick={() => change(shiftDate(day, -1))}><ChevronLeft /></button>
    <label><CalendarDays />{label.charAt(0).toUpperCase() + label.slice(1)}
      <input type="date" value={day} min="0001-01-01" max="9999-12-31" required aria-label="Fecha de operación"
        disabled={disabled} onChange={e => e.target.validity.valid && change(e.target.value)} />
    </label>
    <button aria-label="Día siguiente" disabled={disabled || day === '9999-12-31'} onClick={() => change(shiftDate(day, 1))}><ChevronRight /></button>
  </div>
}

function DaySummary({ totals }) {
  const { count, done, total, due, received } = totals
  const bars = Math.min(count, 12)
  return <section className="day-stats" aria-label="Resumen de los pedidos de la fecha">
    <div><span><PackageCheck /> Entregados</span>
      <div className="day-progress"><strong>{done} <small>de {count}</small></strong>
        {count > 0 && <span aria-hidden="true">{Array.from({ length: bars }, (_, i) =>
          <i key={i} className={i < Math.floor(done * bars / count) ? 'filled' : ''} />)}</span>}
      </div>
    </div>
    <div><span><ReceiptText /> Total del día</span><strong>{formatGs(total)}</strong></div>
    <div><span><CircleDollarSign /> Por cobrar</span><strong className="day-due">{formatGs(due)}</strong></div>
    <div><span><CircleCheck /> Cobrado</span><strong className="day-paid">{formatGs(received)}</strong></div>
  </section>
}

function OrderRow({ sale, selected, onSelect, disabled }) {
  const { total, label, due } = orderAmounts(sale)
  const first = sale.items?.[0]
  const product = first?.product_name_snapshot || sale.product_name_snapshot || 'Sin detalle'
  return <button className="day-row op-order" data-status={sale.status} aria-current={selected}
    disabled={disabled} onClick={onSelect}>
    <span><b>{orderTime(sale)}</b><small>{orderCode(sale).replace('PED-', '#')}</small></span>
    <span className="day-identity">
      <OrderProductPhoto product={first ? first.product : sale.product} />
      <span><b>{customerName(sale)}</b>
        <OrderCustomerType sale={sale} />
        <small className="day-product"><span>{first?.quantity > 1 && first.quantity + ' × '}{product}</span>
          {sale.items?.length > 1 && <b>+ {sale.items.length - 1}</b>}</small>
      </span>
    </span>
    <span><OrderBadge sale={sale} /><small>{sale.fulfillment_type === 'pickup' ? 'En local' : sale.delivery_city || sale.delivery_schedule}</small></span>
    <span><b>{formatGs(total)}</b><small className={sale.status === 'cancelled' ? '' : due ? 'day-due' : 'day-paid'}>{label}</small></span>
  </button>
}

function isValidDay(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '0001-01-01' &&
    Number.isFinite(Date.parse(day)) && shiftDate(day, 0) === day
}

export function DailyOperations() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const today = businessDate()
  const day = isValidDay(params.get('fecha')) ? params.get('fecha') : today
  const view = location.state?.daily || {}
  const { selected, descending = true, inspect = false } = view
  // Una transición de React Router puede terminar después de la siguiente tecla.
  const [filter, setFilter] = useState(view.filter || '')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const pending = useRef(false)
  const generation = useRef(0)
  const invalidate = useCallback(() => { generation.current += 1 }, [])
  const workspace = useRef(null)
  const hasCancelled = rows.some(s => s.status === 'cancelled')
  const wanted = view.group || (params.get('grupo') === 'pendientes' ? 'pending' : 'all')
  const group = wanted === 'cancelled' && !hasCancelled ? 'all' : wanted
  const totals = useMemo(() => dayTotals(rows), [rows])
  const results = useMemo(() => filterOrders(rows, filter, descending), [rows, filter, descending])
  const visible = results.filter(s => matchesGroup(s, group))
  const current = visible.find(s => s.id === selected) || visible[0]

  // La búsqueda y el pedido quedan en el historial de esta pantalla, sin datos de clientes en la URL.
  function changeView(changes, date = day) {
    const next = { ...view, filter, ...changes }
    if (next.filter !== filter) setFilter(next.filter)
    const search = new URLSearchParams(params)
    search.set('fecha', date)
    if (next.group === 'pending') search.set('grupo', 'pendientes')
    else if (next.group) search.delete('grupo')
    setParams(search, { replace: true, state: { daily: next } })
    setMessage('')
  }
  function changeDate(date) {
    if (!isValidDay(date) || date === day) return
    changeView({ group: 'all', inspect: false, selected: null, filter: '' }, date)
  }
  function clear() {
    changeView({ group: 'all', filter: '', inspect: false, selected: null })
  }
  function select(sale) {
    changeView({ selected: sale.id, inspect: true })
    requestAnimationFrame(() => {
      const back = workspace.current?.querySelector('.day-back')
      if (back?.offsetWidth) {
        back.focus({ preventScroll: true })
        workspace.current.scrollIntoView({ block: 'start' })
      }
    })
  }
  function back() {
    changeView({ inspect: false })
    requestAnimationFrame(() => {
      const row = workspace.current?.querySelector('.op-order[aria-current=true]')
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }

  const load = useCallback(async () => {
    invalidate()
    const token = generation.current
    setLoading(true)
    setError('')
    try {
      const data = await getDailyOperations(day)
      if (token === generation.current) {
        setRows(data)
        setRevision(n => n + 1)
      }
    } catch (err) {
      if (token === generation.current) {
        setRows([])
        setError(err.message || 'No se pudieron cargar los pedidos.')
      }
    } finally {
      if (token === generation.current) setLoading(false)
    }
  }, [day, invalidate])
  useEffect(() => {
    setRows([])
    load()
    return invalidate
  }, [load, invalidate])

  function saved(result) {
    changeView({selected:result.id,group:'all',inspect:false})
    setMessage(orderCode({sale_number:result.number}) + ' guardado.' + (result.invoice_warning?' La factura quedó pendiente.':''))
    return load()
  }

  async function act(args, onError) {
    if (pending.current || loading || !current) return
    pending.current = true
    const token = generation.current
    setBusy(true)
    setError('')
    setMessage('')
    const next = args.p_next_status
    try {
      if (next === 'cancelled') {
        const result = await updateSaleStatus(current.id, next, args)
        if (result.id !== current.id || result.status !== next) {
          throw new Error('No se pudo confirmar la cancelación. Actualizá los pedidos para verificar el estado.')
        }
      } else {
        await operationRpc('admin_operate_sale_v2', { p_sale_id: current.id, p_expected_status: current.status, ...args })
      }
      if (token !== generation.current) return
      const keepGroup = !next || matchesGroup({ ...current, status: next }, group)
      changeView({ selected: current.id, group: keepGroup ? group : 'all', inspect: next !== 'delivered_paid' })
      const text = next === 'cancelled' ? 'Pedido cancelado' : next === 'delivered_paid' ? 'Entregado y cobrado' : next === 'out_for_delivery' ? 'En reparto'
        : args.p_contacted ? 'Cliente contactado' : 'Contacto pendiente'
      setMessage(orderCode(current) + ' · ' + text)
      await load()
    } catch (err) {
      if (token === generation.current) {
        const showError = onError || setError
        showError(err.message || 'No se pudo actualizar el pedido.')
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const detailOpen = inspect && current
  const showData = rows.length > 0 || (!loading && !error)
  return <div ref={workspace} className={'admin-page ax-page cam-workspace op-page' + (detailOpen ? ' day-open' : '')}>
    <div className="day-heading">
      <h1>{day === today ? 'Operación de hoy' : 'Operación diaria'}</h1>
      {day !== today && <button className="day-today" onClick={() => changeDate(today)} disabled={busy}>Hoy</button>}
      <DayPicker day={day} change={changeDate} disabled={busy} />
      {!busy && <FlexibleSale label="+ Venta rápida" className="day-primary" defaults={{operation_date:day}} onSaved={saved}/>}
      <Link className="day-link" to="/admin/ventas/nueva"><Plus /> Crear pedido</Link>
    </div>
    {showData && <DaySummary totals={totals} />}
    {message && <div className="day-notice" role="status">{message}
      <button aria-label="Cerrar aviso" onClick={() => setMessage('')}><X /></button></div>}
    {error && <div className="day-notice day-error" role="alert">{error}
      <button disabled={busy || loading} onClick={load}><RefreshCw /> Actualizar</button></div>}
    {loading && <div role="status" className="day-loading">Actualizando pedidos…</div>}
    <nav className="op-filters" aria-label="Estado de los pedidos">
      {Object.entries(groups).filter(([key]) => key !== 'cancelled' || hasCancelled).map(([key, label]) =>
        <button key={key} aria-pressed={group === key} disabled={busy}
          onClick={() => changeView({ group: key, selected: null, inspect: false })}>
          {label} <span>{results.filter(s => matchesGroup(s, key)).length}</span>
        </button>)}
    </nav>
    <div className={'day-grid' + (!current ? ' day-empty-grid' : '')} aria-busy={loading}>
      <section className="day-queue" aria-label="Pedidos del día">
        <div className="day-tools">
          <label className="cz-op-filter"><Search />
            <input type="search" aria-label="Buscar pedido, cliente, tipo de cliente, revendedor, celular o producto" placeholder="Buscar pedidos"
              value={filter} disabled={busy} onChange={e => changeView({ filter: e.target.value, inspect: false, selected: null })}
              onKeyDown={e => { if (e.key === 'Enter' && visible.length) select(visible[0]) }} />
          </label>
          <button className="day-sort" aria-label={descending ? 'Mostrar primero los más antiguos' : 'Mostrar primero los más recientes'}
            disabled={busy} onClick={() => changeView({ descending: !descending, selected: current?.id })}>
            {descending ? <ArrowDownWideNarrow /> : <ArrowUpNarrowWide />} Hora
          </button>
          <button className="day-refresh" aria-label="Actualizar pedidos" disabled={busy || loading} onClick={load}><RefreshCw /></button>
        </div>
        {visible.length > 0 ? <>
          <div className="day-row day-head"><span>Pedido</span><span>Cliente y producto</span><span>Entrega</span><span>Importe</span></div>
          {visible.map(sale => <OrderRow key={sale.id} sale={sale} selected={current.id === sale.id} onSelect={() => select(sale)} disabled={busy} />)}
          <div className="day-footer" role="status"><span>{visible.length} {visible.length === 1 ? 'pedido' : 'pedidos'}</span>
            <span>Saldo de la lista <b>{formatGs(dayTotals(visible).due)}</b></span></div>
        </> : showData && <div className="day-empty" role="status">
          <SearchX />{rows.length ? 'Sin pedidos para esta selección.' : 'Sin pedidos para esta fecha.'}
          {rows.length ? <button onClick={clear}>Ver todos</button> : day !== today && <button onClick={() => changeDate(today)}>Volver a hoy</button>}
        </div>}
      </section>
      {current && <DailyOrderDetail key={current.id + ':' + revision} sale={current} back={back} act={act} disabled={busy || loading} saving={busy} onSaved={saved} />}
    </div>
  </div>
}
