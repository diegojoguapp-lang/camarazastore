import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { CompactPageHeader, OrderListItem } from '../../components/ResellerUX'
import { getCurrentProfile } from '../../lib/roles'
import { getMyOperationHome } from '../../lib/operationApi'
import { CommissionBalances } from '../../components/CommissionBalances'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'

const tabs = [['confirmed','Coordinados'],['out_for_delivery','En camino'],['delivered_paid','Entregados']]

export function PanelHome() {
  const [profile,setProfile] = useState(null)
  const [summary,setSummary] = useState(null)
  const [error,setError] = useState('')
  const [retry,setRetry] = useState(0)
  const [status,setStatus] = useState('')

  useEffect(() => {
    let active = true
    setError('')
    Promise.all([getCurrentProfile(),getMyOperationHome()]).then(([person,home])=>{
      if (!active) return
      setProfile(person)
      setSummary(home)
      setStatus(tabs.find(([key])=>home.today.rows.some(order=>order.status===key))?.[0] || 'confirmed')
    }).catch(() => { if (active) setError('No se pudo cargar tu resumen.') })
    return () => {active=false}
  }, [retry])

  const orders = summary?.today.rows || []
  const week = summary?.weeks?.[0]
  const previous = summary?.weeks?.[1]
  return <ResellerPanelLayout><div className="rx-page ov-home">
    {error ? <div className="error-box" role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div> :
      !summary ? <p role="status">Cargando tu cuenta…</p> : <>
        <CompactPageHeader profile={profile} title={'Hola, ' + (profile.full_name?.trim().split(' ')[0] || 'revendedor')}/>
        {week && <div className="rx-week">
          <div><span>Tu comisión esta semana</span><strong>{formatGs(week.commission)}</strong>
            <small>{formatDatePy(week.start_date)}{week.end_date && ' al '+formatDatePy(week.end_date)}</small>
          </div>
          <div><span>Ventas entregadas</span><b>{formatGs(week.sales)}</b><small>{week.delivered} de {week.orders} pedidos · {week.out_for_delivery || 0} en camino</small></div>
          <div><span>Pago programado</span><b>{formatDatePy(week.payment_day,{weekday:'long',day:'numeric',month:'long'})}</b>
            <Link to="/panel/pagos">Ver mis pagos <ArrowRight size={15}/></Link></div>
        </div>}
        <section className="rx-today">
          <div className="rx-section-head"><h2>Pedidos de hoy</h2><Link to="/panel/ventas?periodo=today">Ver todos <ArrowRight size={15}/></Link></div>
          <div className="ov-today-tabs">{tabs.map(([key,label])=>
            <button key={key} aria-pressed={key===status} onClick={()=>setStatus(key)}>{label}<b>{summary.counts?.[key] ?? orders.filter(s=>s.status===key).length}</b></button>)}</div>
          <div className="rx-order-list">
            {orders.filter(s=>s.status===status).map(sale=><OrderListItem sale={sale} key={sale.id}/>)}
            {!orders.some(s=>s.status===status) && <p className="rx-empty">Hoy no hay pedidos en este estado.</p>}
          </div>
        </section>
        <section><div className="rx-section-head"><h2>Mis comisiones</h2></div><CommissionBalances balances={summary.balances}/></section>
        {previous && <details className="rx-section"><summary>Semana anterior · {formatGs(previous.commission)} de comisión</summary>
          <p>{formatDatePy(previous.start_date)}{previous.end_date && ' al '+formatDatePy(previous.end_date)} · {previous.delivered} de {previous.orders} pedidos entregados · {previous.out_for_delivery || 0} en camino</p>
          <p>Ventas por {formatGs(previous.sales)}{previous.payment_day && ' · Pago programado para el '+formatDatePy(previous.payment_day)}</p>
          <Link className="rx-text" to="/panel/ventas?periodo=last_week">Ver ventas de esa semana</Link>
        </details>}
      </>}
  </div></ResellerPanelLayout>
}
