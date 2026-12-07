import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RefreshCw } from 'lucide-react'
import { AdminPageHeader } from '../../components/AdminUX'
import { getDailyOperations, operationRpc } from '../../lib/operationApi'
import { businessDate, customerWhatsApp, orderCode } from '../../lib/operationDates'
import { formatGs } from '../../lib/utils'
import { formatDatePy } from '../../lib/dateUtils'
import './dailyOperations.css'

const groups={coordinate:'Por coordinar',pickup:'Para retirar',route:'En reparto',pending:'Pendientes',all:'Todos',done:'Entregados'}
function orderGroup(sale) {
  if (sale.status==='delivered_paid') return 'done'
  if (sale.fulfillment_type==='pickup') return 'pickup'
  return sale.status==='out_for_delivery' ? 'route' : 'coordinate'
}

export function DailyOperations() {
  const [day, setDay] = useState(() => new URLSearchParams(window.location.search).get('fecha') || businessDate())
  const [group,setGroup] = useState(() => new URLSearchParams(window.location.search).get('grupo') === 'pendientes' ? 'pending' : 'all')
  const [filter, setFilter] = useState('')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const pending = useRef(false)
  const generation = useRef(0)
  const load = async () => {
    const token = ++generation.current
    setLoading(true)
    try {
      const data = await getDailyOperations(day)
      if (token === generation.current) { setRows(data); setError('') }
    } catch (err) { if (token === generation.current) setError(err.message) }
    finally { if (token === generation.current) setLoading(false) }
  }
  useEffect(() => { setRows([]); load(); return () => { generation.current++ } }, [day])
  const act = async (sale, args) => {
    if (pending.current) return
    pending.current = true
    setBusy(sale.id)
    setError('')
    try {
      await operationRpc('admin_operate_sale_v2', { p_sale_id: sale.id, p_expected_status: sale.status, ...args })
      setMessage('Pedido actualizado.')
      await load()
    } catch (err) { setError(err.message) }
    finally { pending.current = false; setBusy('') }
  }
  const normalize = value => value.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  const words = normalize(filter.trim()).split(/\s+/).filter(Boolean)
  const visible = words.length ? rows.filter(sale => {
    const value = normalize([orderCode(sale), sale.customer_name_snapshot || sale.customer?.full_name,
      sale.customer_phone_snapshot || sale.customer?.phone, sale.reseller?.full_name, sale.delivery_city,
      ...sale.items.map(item => item.product_name_snapshot)].filter(Boolean).join(' '))
    return words.every(word => value.includes(word))
  }) : rows
  const matchesGroup = (sale, key) => key === 'all' || (key === 'pending' ? ['confirmed','preparing','out_for_delivery'].includes(sale.status) : orderGroup(sale) === key)
  const filtered = visible.filter(sale => matchesGroup(sale, group))
  return <div className="admin-page ax-page op-page">
    <AdminPageHeader title="Operación de hoy" actions={<Link className="secondary-button" to="/admin/ventas/nueva"><Plus size={16} /> Crear pedido</Link>} />
    <div className="op-toolbar">
      <label>Fecha<input type="date" required value={day} disabled={Boolean(busy)} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
      <label className="cz-op-filter">Filtrar pedidos<input type="search" value={filter} placeholder="N.º de pedido, cliente o producto" onChange={e => setFilter(e.target.value)} /></label>
      <button className="icon-button" title="Actualizar" aria-label="Actualizar" disabled={loading} onClick={load}><RefreshCw size={18} /></button>
    </div>
    {words.length > 0 && <span className="cz-op-count" role="status">{visible.length} de {rows.length} pedidos</span>}
    {error && <div role="alert" className="error-box">{error}</div>}
    {message && <p role="status">{message}</p>}
    {loading && <p role="status">Cargando pedidos...</p>}
    <nav className="op-filters" aria-label="Estado de los pedidos">
      {Object.entries(groups).map(([key,label])=><button key={key} aria-pressed={group===key} onClick={()=>setGroup(key)}>
        {label} <b>{visible.filter(s=>matchesGroup(s,key)).length}</b></button>)}
    </nav>
    <div className="op-list" aria-busy={loading}>
      {filtered.length>0 && <div className="op-row op-labels"><span>Hora / pedido</span><span>Cliente</span><span>Entrega</span><span>Pago</span><span>Importe</span><span>Próxima acción</span></div>}
      {filtered.map(sale=>{
        const phone=sale.customer_phone_snapshot || sale.customer?.phone
        const contact=customerWhatsApp(phone)
        const pickup=sale.fulfillment_type==='pickup'
        const paid=sale.status==='delivered_paid' || Boolean(sale.financial_income_movement_id)
        const payable=pickup && ['confirmed','preparing'].includes(sale.status) && !paid && !Number(sale.amount_received) && sale.payment_timing!=='prepaid'
        return <article className="op-row op-order" data-status={sale.status} key={sale.id}>
          <div><strong><Link to={'/admin/ventas/'+sale.id}>{orderCode(sale)}</Link></strong>
          <small>{formatDatePy(sale.created_at,{hour:'2-digit',minute:'2-digit',hour12:false})}</small></div>
          <div><strong>{sale.customer_name_snapshot || sale.customer?.full_name || 'Cliente'}</strong>
          {contact && <a href={contact} target="_blank" rel="noreferrer">WhatsApp</a>}</div>
          <div>{pickup?'Retiro en local':sale.fulfillment_type==='delivery'?'Delivery':'Encomienda'}<small>{sale.delivery_schedule || sale.delivery_city}</small></div>
          <div>{paid?'Cobrado':Number(sale.amount_received)>0?'Con anticipo':'Pendiente'}</div>
          <b className="op-amount">{formatGs(sale.total_collected)}</b>
          <div>{payable ? <Link className="secondary-button" to={'/admin/caja?pedido='+sale.sale_number}>Cobrar en Caja</Link>
            : sale.status==='delivered_paid' || (pickup && sale.status!=='out_for_delivery') ? <Link to={'/admin/ventas/'+sale.id}>Ver pedido</Link>
            : <button className="secondary-button op-next" disabled={Boolean(busy)||loading} onClick={()=>act(sale,{p_next_status:sale.status==='out_for_delivery'?'delivered_paid':'out_for_delivery'})}>
              {busy===sale.id?'Guardando…':sale.status==='out_for_delivery'?'Confirmar entrega y cobro':'Enviar a reparto'}</button>}
            {sale.status==='confirmed' && <label className="op-contact"><input type="checkbox" checked={Boolean(sale.customer_contacted_at)} disabled={Boolean(busy)} onChange={e=>act(sale,{p_contacted:e.target.checked})}/>Contactado</label>}</div>
          <details className="op-line-details"><summary>Productos y cobro</summary>
            {sale.items.map(i=><div key={i.id}>{i.quantity} × {i.product_name_snapshot}</div>)}
            <div>Envío {formatGs(sale.delivery_charged)} · {sale.account?.name || 'Cobro por definir'}</div>
            {sale.register_transfer_amount>0 && <div>Transferencia {formatGs(sale.register_transfer_amount)}</div>}
            {sale.cash_tendered_amount!=null && <div>Efectivo recibido {formatGs(sale.cash_tendered_amount)} · Vuelto {formatGs(Math.max(0,sale.cash_tendered_amount-(sale.total_collected-Number(sale.register_transfer_amount||0))))}</div>}
          </details>
        </article>
      })}
      {!loading && !filtered.length && <p>Sin pedidos para esta selección.</p>}
    </div>
  </div>
}
