import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Circle, CircleDashed, Flag, Pencil, Plus, RefreshCw } from 'lucide-react'
import { AdminDataTable, AdminModal, AdminPageHeader } from '../../components/AdminUX'
import { assignPlanPayment, getFinanceMonth, saveFinanceCommitment } from '../../lib/monthlyFinanceApi'
import { shareOf } from '../../lib/financeCharts'
import { SalesPace } from './SalesPace'
import { FinanceInsights,MonthProgress } from './FinanceInsights'
import { CommitmentPayment } from './CommitmentPayment'
import { allocateTreasury } from '../../lib/monthlyInsights'
import { Amount, FinanceTabs, GoalStage, SalesTrend } from './FinanceVisuals'
import { commitmentStatus, monthlyCashGoal, monthlyFinanceSummary } from '../../lib/monthlyFinancePlan'
import { businessDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import '../../styles/business.css'

function dueLabel(item) {
  if (!item.due_by) return 'Sin fecha'
  return item.due_from && item.due_from !== item.due_by ? 'Del ' + item.due_from + ' al ' + item.due_by : 'Día ' + item.due_by
}

function MonthlyPlanPeriod({ month,onMonth }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(null)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [updated,setUpdated] = useState(null)
  const [refreshIssue,setRefreshIssue] = useState(false)
  const [schedule, setSchedule] = useState('all')
  const [scope,setScope] = useState('Todos')
  const [payment,setPayment] = useState(null)
  const version = useRef(0)

  const load = useCallback(async (background = false) => {
    const token = ++version.current
    if (!background) { setLoading(true); setError('') }
    try {
      const result = await getFinanceMonth(month,true)
      if (token === version.current) { setData(result); setUpdated(Date.now()); setRefreshIssue(false) }
    } catch (err) {
      if (token === version.current) {
        if (background) setRefreshIssue(true)
        else { setData(null); setError(err.message) }
      }
    } finally {
      if (token === version.current) setLoading(false)
    }
  }, [month])
  useEffect(() => { load() }, [load])
  const currentMonth = data?.today?.slice(0,7)===month
  useEffect(()=>{
    if (!currentMonth || loading || busy || form || payment) return
    let pending=false
    const refresh=async ()=>{
      if (pending || document.visibilityState!=='visible' || Date.now()-updated<60000) return
      pending=true
      try { await load(true) } finally { pending=false }
    }
    const interval=window.setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{window.clearInterval(interval);document.removeEventListener('visibilitychange',refresh)}
  },[busy,currentMonth,form,load,loading,updated,payment])

  function edit(item) {
    setFormError('')
    setForm(item ? { ...item, due_from: item.due_from ?? '', due_by: item.due_by ?? '' } :
      { item_key: crypto.randomUUID(), name: '', amount: '', due_from: '', due_by: '' })
  }
  async function save(event) {
    event.preventDefault()
    if (form.due_from && (!form.due_by || Number(form.due_from) > Number(form.due_by))) {
      setFormError('El día final debe ser igual o posterior al día inicial.')
      return
    }
    setBusy(true)
    setFormError('')
    try {
      await saveFinanceCommitment(month, form)
      setForm(null)
      setNotice('Compromiso guardado.')
      await load()
    } catch (err) { setFormError(err.message) }
    finally { setBusy(false) }
  }
  async function assign(entry, key) {
    setBusy(true)
    setError('')
    try {
      await assignPlanPayment(entry, data.items.find(item => item.item_key === key))
      setNotice('Asignación guardada.')
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  const summary = data && monthlyFinanceSummary(data, month, schedule)
  const reserves = currentMonth && data.insights ? allocateTreasury(summary.items,data.insights.treasury) : null
  const amt = value => value === null ? 'Sin estimación' : formatGs(value)
  const done = summary?.items.filter(i=>i.amount>0 && i.pending===0).length || 0
  const visibleItems = summary?.items.filter(i=>scope==='Todos' || (scope==='Por pagar' ? i.pending>0 : i.amount>0 && i.pending===0)) || []
  return <>
    <div className="fin-view-bar"><FinanceTabs current="Meta mensual"/><div className="plan-tools">
      <label>Días de venta <select value={schedule} onChange={e => setSchedule(e.target.value)}>
        <option value="all">Todos los días</option><option value="mon-sat">Lunes a sábado</option><option value="mon-fri">Lunes a viernes</option>
      </select></label>
      <button className="fin-refresh" title="Actualizar ventas" aria-label="Actualizar ventas" disabled={loading || busy} onClick={()=>load()}><RefreshCw size={16}/></button>
    </div></div>
    {error && <div role="alert" className="error-box">{error}</div>}
    {refreshIssue && <p role="status">La última actualización falló. Se muestran los datos de las {formatDatePy(updated,{hour:'2-digit',minute:'2-digit'})}.</p>}
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Consultando ventas y compromisos…</p>}
    {!loading && summary && <>
      <MonthProgress month={month} today={data.today} onToday={onMonth} profit={Number(data.contribution)} target={monthlyCashGoal+summary.posted+summary.pending}/>
      <nav className="ins-jumps" aria-label="Ir a una sección del plan"><a href="#venta-diaria">Ventas y objetivo</a><a href="#analisis-financiero">Productos, stock y canales</a><a href="#deudas-mensuales">Deudas y reservas</a></nav>
      <div className="fin-spread" id="venta-diaria"><section className="fin-cover plan-highlight" aria-label="Venta diaria necesaria">
        <h2 className="fin-caption"><Flag size={17}/> Falta vender por día</h2><Amount value={summary.dailySales}/>
        <p>{summary.gap === 0 ? 'Meta cubierta para este mes.' : summary.days === 0 ? 'Sin días de venta restantes en el período.' :
          summary.margin === null ? 'Todavía no hay ventas de referencia para estimar el margen.' :
          summary.margin <= 0 ? 'El margen real debe ser positivo para estimar las ventas necesarias.' :
          summary.days + ' días de venta restantes'}</p>
        <div className="fin-cover-foot"><div><span>Ventas que faltan</span><b>{amt(summary.remainingSales)}</b></div>
          <div><span>Margen de referencia</span><b>{summary.margin===null?'Sin datos':summary.margin.toLocaleString('es-PY',{style:'percent',maximumFractionDigits:2})}</b></div></div>
      </section><SalesTrend trend={data.trend} data={data}/></div>
      <section className="fin-progress-board fin-paper"><div className="fin-section-intro"><h2>Avance hacia la meta</h2>
        <span>Ganancia libre objetivo</span><b>{formatGs(monthlyCashGoal)}</b></div>
        <GoalStage name="Cubrir los gastos del mes" value={Math.max(0,Math.min(Number(data.contribution),summary.posted+summary.pending))} goal={summary.posted+summary.pending}/>
        <GoalStage name="Acumular ganancia libre" value={Math.max(0,summary.free)} goal={monthlyCashGoal}/>
      </section>
      <details className="fin-breakdown"><summary>Ver cálculo de la meta</summary>
        <dl className="business-facts">
          {[
            ['Ventas entregadas y cobradas',formatGs(data.revenue)],['Ganancia de esas ventas',formatGs(data.contribution)],
            ['Margen de referencia',summary.margin === null ? 'Sin datos' : summary.margin.toLocaleString('es-PY',{style:'percent',maximumFractionDigits:2})],
            ['Egresos registrados',formatGs(summary.posted)],['Compromisos por cubrir',formatGs(summary.pending)],
            ['Disponible tras cubrir el mes',formatGs(summary.free)],['Ganancia que falta',formatGs(summary.gap)]
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <p>La ganancia de las ventas ya descuenta mercadería y comisiones. Para estimar el disponible se restan los egresos registrados y el saldo pendiente de los compromisos.</p>
        <p>{summary.reference ? 'Sin pedidos entregados en el mes. La referencia toma hasta 30 días anteriores al período o al último día transcurrido.' :
          'La proyección usa el margen de los pedidos entregados y pagados de este mes.'}</p>
      </details>
      <FinanceInsights insights={data.insights} month={month}/>
      <SalesPace month={month} data={data} schedule={schedule}/>
      <section id="deudas-mensuales" className="fin-commitments fin-paper">
        <div className="fin-section-head plan-heading"><div><h2>Deudas y gastos mensuales</h2><p>{done} de {summary.items.filter(i=>i.amount>0).length} cubiertos · {formatGs(summary.planned)} previstos</p></div>
          <button className="primary-button" onClick={() => edit(null)}><Plus size={15}/> Agregar compromiso</button></div>
        {reserves?<div className="ins-reserve"><div><span>Tesorería disponible hoy</span><b>{formatGs(data.insights.treasury)}</b></div>
          <div><span>Alcanza a cubrir</span><b>{formatGs(Math.min(summary.pending,data.insights.treasury))}</b></div>
          <div><span>Falta reservar</span><b>{formatGs(Math.max(0,summary.pending-data.insights.treasury))}</b></div>
          <small>Distribución sugerida del saldo de caja y bancos por vencimiento. Excluye el efectivo de turnos abiertos. Cada guaraní se asigna a una sola deuda.</small></div>:
          <p className="ins-note">{currentMonth?'La tesorería no está disponible. Actualizá para consultar la cobertura.':'La cobertura de tesorería se muestra en el mes actual.'}</p>}
        <div className="fin-switch fin-list-switch" aria-label="Filtrar compromisos">{['Todos','Por pagar','Cubiertos'].map(s=><button key={s} aria-pressed={scope===s} onClick={()=>setScope(s)}>{s}</button>)}</div>
        <div className="fin-checklist ins-debts"><div className="fin-check-head" aria-hidden="true"><span>Compromiso</span><span>Pago registrado</span><span>Saldo y cobertura</span><span>Acciones</span></div>
        <ul>{visibleItems.map(i=>{
          const status=commitmentStatus(i,month,data.today)
          const covered=status==='Cubierto' && i.amount>0
          const Icon=covered?Check:i.paid>0?CircleDashed:Circle
          const reserve=reserves?.get(i.item_key)
          const managedPaid=data.entries.filter(e=>e.item_key===i.item_key && data.insights?.managed.includes(e.id)).reduce((n,e)=>n+Number(e.amount),0)
          return <li key={i.item_key} className={covered?'fin-complete':''}>
            <div className="fin-item-name"><i><Icon size={18} aria-hidden="true"/></i><div>{covered?<s>{i.name}</s>:<b>{i.name}</b>}
              <small><span className={status==='Vencido'?'fin-overdue':''}>{status}</span> · {dueLabel(i)}</small></div></div>
            <div className="fin-paid"><small>{formatGs(i.paid)} de {formatGs(i.amount)}</small><progress aria-label={'Pago de '+i.name} max="1" value={shareOf(i.paid,i.amount)}/></div>
            <div className="ins-debt-money"><b>{formatGs(i.pending)} por pagar</b>{reserve && i.pending>0 && <>
              <small>{formatGs(reserve.covered)} con tesorería</small><small>Falta reservar <strong>{formatGs(reserve.missing)}</strong></small>
              <progress aria-label={'Cobertura de '+i.name} value={reserve.covered} max={i.pending}/></>}</div>
            <div className="ins-debt-actions">{data.insights && month<=data.today.slice(0,7) && <>
              {i.pending>0 && <button className="secondary-button" onClick={()=>setPayment({item:i,undo:false,data})}>Marcar pagado</button>}
              {(covered || managedPaid>0) && <button className="secondary-button" onClick={()=>setPayment({item:i,undo:true,data})}>{managedPaid>0 && i.paid>managedPaid?'Corregir pago':'Volver a pendiente'}</button>}</>}
              <button className="fin-edit" title={'Editar '+i.name} aria-label={'Editar '+i.name} onClick={()=>edit(i)}><Pencil size={15}/></button></div>
          </li>})}</ul></div>
          {visibleItems.length===0 && <p className="fin-empty">{scope==='Todos'?'Todavía no hay compromisos para este mes.':'Sin compromisos en esta selección.'}</p>}
      </section>
      <section className="fin-payments fin-paper">
        <div className="fin-section-head"><h2>Pagos registrados</h2><Link className="secondary-button" to="/admin/gastos">Registrar gasto</Link></div>
        <p>Asigná cada gasto o egreso manual a su compromiso para descontarlo del saldo pendiente. Dejá los gastos adicionales como «Fuera del presupuesto».</p>
        <AdminDataTable rows={data.entries} getKey={e => e.kind + e.id} empty="Sin pagos registrados en el período." columns={[
          {key:'description',label:'Descripción'}, {key:'day',label:'Fecha',render:e => formatDatePy(e.day)},
          {key:'amount',label:'Importe',align:'right',render:e => formatGs(e.amount)},
          {key:'action',label:'Corresponde a',render:e => <select aria-label={'Asignar ' + e.description} disabled={busy || data.insights?.managed.includes(e.id)}
            value={e.item_key || ''} onChange={event => assign(e,event.target.value)}>
            <option value="">Fuera del presupuesto</option>{data.items.map(i => <option key={i.item_key} value={i.item_key}>{i.name}</option>)}
          </select>}
        ]}/>
      </section>
    </>}
    {payment && <CommitmentPayment {...payment} month={month} onClose={()=>setPayment(null)} onSaved={async msg=>{
      setPayment(null);setNotice(msg);await load()
    }}/>}
    <AdminModal open={Boolean(form)} title={form?.revision ? 'Editar compromiso' : 'Agregar compromiso'} onClose={busy ? undefined : () => setForm(null)}>
      {form && <form className="ax-drawer-form" onSubmit={save}>
        <label>Concepto<input required maxLength="100" value={form.name} onChange={e => setForm({...form,name:e.target.value})}/></label>
        <label>Importe mensual (Gs.)<input required type="number" min="0" max="999999999999" step="1" value={form.amount} onChange={e => setForm({...form,amount:e.target.value})}/></label>
        <label>Día de vencimiento (opcional)<input type="number" min="1" max="31" value={form.due_by} onChange={e => setForm({...form,due_by:e.target.value})}/></label>
        <label>Desde qué día se puede pagar (opcional)<input type="number" min="1" max="31" value={form.due_from} onChange={e => setForm({...form,due_from:e.target.value})}/></label>
        <p>Se repite desde {month.slice(5)}/{month.slice(0,4)} hasta el próximo cambio. Ingresá 0 cuando termine una cuota.</p>
        {formError && <div className="error-box" role="alert">{formError}</div>}
        <button className="primary-button" disabled={busy}>{busy ? 'Guardando…' : 'Guardar compromiso'}</button>
      </form>}
    </AdminModal>
  </>
}

export function MonthlyFinancePlan() {
  const [month, setMonth] = useState(() => businessDate().slice(0, 7))
  return <div className="admin-page ax-page business-page cam-workspace fin-workspace monthly-plan">
    <AdminPageHeader eyebrow="Finanzas" title="Meta mensual" actions={<label>Mes del plan<input type="month" required value={month}
      onChange={e => { if (/^\d{4}-\d{2}$/.test(e.target.value)) setMonth(e.target.value) }}/></label>}/>
    <MonthlyPlanPeriod key={month} month={month} onMonth={setMonth}/>
  </div>
}
