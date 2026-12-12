import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CheckCircle2, Plus, Settings2, RefreshCw, Truck, XCircle, CalendarCheck } from 'lucide-react'
import { AdminDataTable, AdminMetric, AdminModal, AdminPageHeader, MoneyCell } from '../../components/AdminUX'
import { closeBusinessDay, getBusinessDashboard, saveBusinessGoals } from '../../lib/adminBusinessApi'
import { cancellationLabel, goalProgress } from '../../lib/businessOperations'
import { formatDatePy } from '../../lib/dateUtils'
import { supabase } from '../../lib/supabase'
import { formatGs } from '../../lib/utils'
import { businessDate } from '../../lib/operationDates'
import { DailyUnitGoal } from './DailyUnitGoal'
import { dailyUnitGoal } from '../../lib/dailyUnits'
import '../../styles/business.css'

function Channels({ rows = [] }) {
  return <AdminDataTable rows={rows} columns={[
    { key: 'kind', label: 'Canal', render: (r) => r.kind === 'wholesale' ? 'Mayoristas' : r.kind === 'direct' ? 'Cliente final' : 'Revendedores' },
    { key: 'delivered_count', label: 'Entregados' },
    { key: 'revenue', label: 'Facturacion', render: (r) => <MoneyCell value={r.revenue} /> },
    { key: 'operating_profit', label: 'Ganancia operativa', render: (r) => <MoneyCell value={r.operating_profit} /> },
    { key: 'commissions_generated', label: 'Comisiones', render: (r) => <MoneyCell value={r.commissions_generated} /> }
  ]} />
}

function PeriodSummary({ title, data, goal }) {
  const progress = goalProgress(data.delivered_count, goal)
  return <section className="business-section">
    <h2>{title}</h2>
    <div className="business-inline"><strong>{data.delivered_count} / {goal}</strong><span>{progress.percent}%</span></div>
    <progress max="100" value={progress.bar} aria-label={`Cumplimiento ${title}`} />
    <dl className="business-facts">
      <div><dt>Facturacion</dt><dd>{formatGs(data.revenue)}</dd></div>
      <div><dt>Ganancia operativa</dt><dd>{formatGs(data.operating_profit)}</dd></div>
      <div><dt>Cancelados</dt><dd>{data.cancelled_count}</dd></div>
    </dl>
  </section>
}

export function AdminDashboard() {
  const [openCount,setOpenCount] = useState(null)
  const [data, setData] = useState(null)
  const [date, setDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [goals, setGoals] = useState(null)
  const [closeOpen, setCloseOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [chartDays, setChartDays] = useState(14)
  const request = useRef(0)

  const load = useCallback(async selected => {
    const version = ++request.current
    setLoading(true)
    setError('')
    try {
      const [next, cash] = await Promise.all([getBusinessDashboard(selected || null), Promise.resolve(supabase.from('cash_sessions').select('id', {head:true,count:'exact'}).eq('status','open')).catch(() => ({count:null}))])
      if(version === request.current) setOpenCount(cash.count ?? null)
      if (version === request.current) { setData(next); setDate(next.business_date) }
    } catch (err) {
      if (version === request.current) { setError(err.message); setData(null) }
    } finally { if (version === request.current) setLoading(false) }
  }, [])

  useEffect(() => { load(''); return () => { request.current += 1 } }, [load])

  async function saveGoals(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try { await saveBusinessGoals(goals); setGoals(null); await load(date); setNotice('Metas actualizadas.') }
    catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  async function closeDay() {
    setSaving(true)
    setError('')
    try { await closeBusinessDay(date); setCloseOpen(false); await load(date); setNotice('Cierre guardado.') }
    catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  const today = data?.today
  const future = date > businessDate()
  const goal = data?.settings.daily_delivered_goal
  const progress = goalProgress(today?.delivered_count, goal)
  const closure = data?.closure
  const closing = closure?.snapshot || today
  const closingGoal = closure?.goal || goal
  const chart = data?.chart.slice(-chartDays) || []
  const chartMax = Math.max(goal || 1, ...chart.map((d) => Number(d.delivered_count)))

  return <div className="admin-page ax-page business-page cz-business">
    <AdminPageHeader title="Resumen comercial" actions={<>
      <button type="button" className="secondary-button cz-dashboard-refresh" aria-label="Actualizar" title="Actualizar" onClick={() => load(date)} disabled={loading}><RefreshCw size={16} /><span>Actualizar</span></button>
      <button type="button" className="secondary-button cz-dashboard-goals" aria-label="Configurar metas" onClick={() => setGoals({ ...data.settings })} disabled={!data || loading}><Settings2 size={16} /><span>Configurar metas</span></button>
      <Link className="primary-button" to="/admin/caja"><Plus size={16} /> Ir a Caja</Link>
    </>} />
    <div className="business-toolbar">
      <label>Fecha del resumen<input type="date" value={date} onChange={(e) => { if (e.target.value) { setDate(e.target.value); load(e.target.value) } }} /></label>
      <Link to={'/admin/operacion?fecha=' + date}>Ver operación de la fecha <ArrowUpRight size={16} /></Link>
    </div>
    {error && <div className="error-box" role="alert">{error}</div>}
    {notice && <p role="status">{notice}</p>}
    {loading && <div className="business-loading" aria-busy="true">Cargando indicadores...</div>}
    {!loading && data && <>
      <div className="business-kpis">
        <AdminMetric label="Ventas del día" value={<MoneyCell value={today.revenue} />} />
        <AdminMetric label="Pedidos pendientes" value={Number(today.coordinated_count || 0) + Number(today.out_for_delivery_count || 0)} hint={<Link to={'/admin/operacion?fecha=' + date + '&grupo=pendientes'}>Ver pendientes</Link>}/>
        <AdminMetric label="Ganancia operativa del día" value={<MoneyCell value={today.operating_profit} />} />
        <AdminMetric label="Caja ahora" value={openCount === null ? 'Sin información' : openCount ? openCount + (openCount === 1 ? ' turno abierto' : ' turnos abiertos') : 'Cerrada'} hint={<Link to="/admin/caja">Ver turnos</Link>} />
      </div>
      <div className="dashboard-compact-goal">
        <DailyUnitGoal day={date} units={future ? null : today.units_sold} future={future}/>
        <article className="business-goal">
          <span>Pedidos entregados</span>
          <strong>{today.delivered_count} / {goal}</strong>
          <progress max="100" value={progress.bar} aria-label="Cumplimiento diario" />
          <p>{progress.message}</p><b>{progress.percent} %</b>
        </article>
      </div>
      <div className="business-operations">
        {[[CalendarCheck,'Coordinados',today.coordinated_count],[Truck,'En camino',today.out_for_delivery_count],[CheckCircle2,'Entregados',today.delivered_count],[XCircle,'Cancelados',today.cancelled_count]].map(([Icon,label,value]) => <div key={label}><Icon size={18} /><span>{label}</span><strong>{value}</strong></div>)}
        <div><span>Pedidos creados</span><strong>{today.created_count}</strong></div>
      </div>
      <section className="business-section"><h2>Por canal · {formatDatePy(date)}</h2><Channels rows={today.channels} /></section>
      <details className="desk-disclosure"><summary>Metas e historial de entregas</summary><div className="business-columns">
        <PeriodSummary title="Semana actual" data={data.week} goal={data.settings.weekly_delivered_goal} />
        <PeriodSummary title="Mes actual" data={data.month} goal={data.settings.monthly_delivered_goal} />
      </div>
      <div className="business-operations">
        <div><span>Promedio diario del mes</span><strong>{(data.month.delivered_count / Math.max(1, data.month.days.length)).toFixed(1)}</strong></div>
        <div><span>Dias con meta cumplida</span><strong>{data.days_goal_met}</strong></div>
        <div><span>Mejor dia del mes</span><strong>{data.best_day || 0} pedidos</strong></div>
        <div><span>Racha actual</span><strong>{data.streak} dias</strong></div>
      </div>
      <section className="business-section">
        <div className="business-inline"><h2>Pedidos entregados por dia</h2><div className="business-segments">{[7,14].map((n) => <button type="button" key={n} aria-pressed={chartDays === n} onClick={() => setChartDays(n)}>{n} dias</button>)}</div></div>
        <div className="business-chart" role="img" aria-label={chart.map((d) => `${d.business_date}: ${d.delivered_count} pedidos`).join(', ')}>
          <div className="business-goal-line" style={{ bottom: `calc(28px + ${(goal / chartMax) * 150}px)` }}><span>Meta {goal}</span></div>
          {chart.map((d) => <div className="business-chart-day" key={d.business_date}><strong>{d.delivered_count}</strong><div style={{ height: `${Number(d.delivered_count) / chartMax * 150}px` }} /><span>{formatDatePy(d.business_date, { day: '2-digit', month: '2-digit' })}</span></div>)}
        </div>
      </section>
      </details>
      <section className="business-section">
        <div className="business-inline"><h2>Cierre diario · {formatDatePy(date)}</h2>{closure ? <span>Cerrado {formatDatePy(closure.closed_at)}</span> : <button className="primary-button" onClick={() => setCloseOpen(true)}>Guardar cierre comercial</button>}</div>
        <p>{closure ? 'Cierre guardado' : 'Resumen en vivo'}</p>
        <details className="desk-disclosure"><summary>Detalle del cierre</summary><dl className="business-facts">
          {Object.entries({ Meta: closingGoal, Entregados: closing.delivered_count, Cumplimiento: `${goalProgress(closing.delivered_count,closingGoal).percent}%`, 'Coordinados pendientes': closing.coordinated_count, 'En camino': closing.out_for_delivery_count, Cancelados: closing.cancelled_count, Facturacion: formatGs(closing.revenue), 'Ganancia operativa': formatGs(closing.operating_profit), Gastos: formatGs(closing.expenses), 'Ganancia neta': formatGs(closing.net_profit), Comisiones: formatGs(closing.commissions_generated), 'Unidades vendidas': closing.units_sold }).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <Channels rows={closing.channels} /></details>
      </section>
      <details className="desk-disclosure"><summary>Últimos cierres</summary><AdminDataTable rows={data.closures} columns={[
        {key:'business_date',label:'Fecha',render:r=><button className="secondary-button" onClick={()=>load(r.business_date)}>{formatDatePy(r.business_date)}</button>},
        {key:'goal',label:'Meta'}, {key:'delivered',label:'Entregados',render:r=>r.snapshot.delivered_count},
        {key:'progress',label:'Cumplimiento',render:r=>`${goalProgress(r.snapshot.delivered_count,r.goal).percent}%`},
        {key:'revenue',label:'Facturacion',render:r=><MoneyCell value={r.snapshot.revenue}/>},
        {key:'profit',label:'Ganancia neta',render:r=><MoneyCell value={r.snapshot.net_profit}/>}
      ]} empty="Todavía no hay cierres guardados." /></details>
      <details className="desk-disclosure"><summary>Cancelaciones, inventario y comisiones</summary><div className="business-columns">
        <section className="business-section"><h2>Cancelaciones del dia</h2><p>Tasa: {today.cancellation_rate || 0}%</p><AdminDataTable rows={today.cancellation_reasons} columns={[{key:'reason',label:'Motivo',render:r=>cancellationLabel(r.reason)},{key:'count',label:'Pedidos'}]} /></section>
        <section className="business-section"><h2>Inventario y comisiones</h2><dl className="business-facts"><div><dt>Saldo actual de cuentas</dt><dd><Link to="/admin/finanzas">{formatGs(data.finance.money_current)}</Link></dd></div><div><dt>Valor inventario</dt><dd>{formatGs(data.finance.inventory_value)}</dd></div><div><dt>Comisiones por pagar</dt><dd>{formatGs(data.finance.pending_commissions)}</dd></div></dl><div className="business-inline"><Link to="/admin/inventario">Inventario</Link><Link to="/admin/comisiones">Comisiones</Link><Link to="/admin/reportes">Reportes</Link></div></section>
      </div></details>
    </>}
    <AdminModal open={Boolean(goals)} title="Configurar metas" onClose={saving ? undefined : () => setGoals(null)}>
      {goals && <form className="ax-drawer-form" onSubmit={saveGoals}>
        <p>La meta diaria de productos es fija en {dailyUnitGoal} unidades entregadas y cobradas. Acá podés ajustar las metas de pedidos.</p>
        {[["daily_delivered_goal","Meta diaria de pedidos entregados",100000],["weekly_delivered_goal","Meta semanal",1000000],["monthly_delivered_goal","Meta mensual",10000000]].map(([key,label,max]) => <label key={key}>{label}<input type="number" min="1" max={max} step="1" required value={goals[key]} onChange={e=>setGoals({...goals,[key]:e.target.value})}/></label>)}
        {error && <div role="alert" className="error-box">{error}</div>}
        <button className="primary-button" disabled={saving}>{saving ? 'Guardando...' : 'Guardar metas'}</button>
      </form>}
    </AdminModal>
    <AdminModal open={closeOpen} title="Guardar cierre comercial" onClose={saving ? undefined : () => setCloseOpen(false)}>
      <p>Guardar el cierre de {formatDatePy(date)} con los importes actuales. El cierre se conserva aunque cambien operaciones posteriormente.</p>
      {error && <div role="alert" className="error-box">{error}</div>}
      <button className="primary-button" disabled={saving} onClick={closeDay}>{saving ? 'Guardando...' : 'Confirmar cierre'}</button>
    </AdminModal>
  </div>
}
