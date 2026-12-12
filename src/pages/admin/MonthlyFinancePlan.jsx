import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, CircleCheck, CircleDashed, Pencil, Plus, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { AdminDataTable, AdminModal } from '../../components/AdminUX'
import { assignPlanPayment, getFinanceMonth, saveFinanceCommitment } from '../../lib/monthlyFinanceApi'
import { SalesPace, ClosingScenario } from './SalesPace'
import { FinanceInsights } from './FinanceInsights'
import { CommitmentPayment } from './CommitmentPayment'
import { allocateTreasury } from '../../lib/monthlyInsights'
import { FinanceHeader, Toggle, SalesTrend, pctCss } from './FinanceVisuals'
import { GoalCard, DayBreakdown } from './FinanceGoals'
import { commitmentStatus } from '../../lib/monthlyFinancePlan'
import { monthEconomics } from '../../lib/salesPace'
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

  const [scenario,setScenario]=useState(false)
  const model=data&&monthEconomics(data,month,schedule)
  const summary=model?.plan
  const reserves=currentMonth&&data.insights?allocateTreasury(summary.items,data.insights.treasury):null
  const done=summary?.items.filter(i=>i.amount>0&&i.pending===0).length||0
  const visibleItems=summary?.items.filter(i=>scope==='Todos'||(scope==='Por pagar'?i.pending>0:i.amount>0&&i.pending===0))||[]
  const today=data?.today||businessDate()
  const jumped=useRef(false)
  useEffect(()=>{
    if (!jumped.current && data && !loading && window.location.hash==='#deudas-mensuales') {
      document.getElementById('deudas-mensuales')?.scrollIntoView({block:'center'})
      jumped.current=true
    }
  },[data,loading])
  return <>
    <div id="finance-desk">
      <FinanceHeader title="Meta mensual" today={today} tools={<div className="month-tools">
        <label>Mes del plan<input type="month" required value={month}
          onChange={e=>{if(/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) onMonth(e.target.value)}}/></label>
        {month!==today.slice(0,7)&&<button className="text-button" onClick={()=>onMonth(today.slice(0,7))}>Mes actual</button>}
        <button className="plain" title="Actualizar ventas" aria-label="Actualizar ventas" disabled={loading||busy} onClick={()=>load()}><RefreshCw/></button>
      </div>}>
        <select aria-label="Días de venta" value={schedule} onChange={e=>setSchedule(e.target.value)}>
          <option value="all">Todos los días</option><option value="mon-sat">Lunes a sábado</option><option value="mon-fri">Lunes a viernes</option>
        </select>
        <button className="primary" disabled={!summary?.days||loading} onClick={()=>setScenario(true)}><SlidersHorizontal/> Simular cierre</button>
      </FinanceHeader>
    {error && <div role="alert" className="error-box">{error}</div>}
    {refreshIssue && <p role="status">La última actualización falló. Se muestran los datos de las {formatDatePy(updated,{hour:'2-digit',minute:'2-digit'})}.</p>}
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Consultando ventas y compromisos…</p>}

      {!loading&&summary&&<div className="page">
        <GoalCard data={data} month={month} schedule={schedule} model={model} onSheet={()=>document.getElementById('venta-diaria')?.scrollIntoView({block:'start'})}/>
        <div className="pair goals">
          <DayBreakdown data={data} model={model} month={month} schedule={schedule}/>
          <section className="paper bills" id="deudas-mensuales">
            <div className="between"><h2>Deudas y gastos</h2><button className="outline" onClick={()=>edit(null)}><Plus/> Agregar</button></div>
            <div className="between debt-summary"><span><CircleCheck/> {done} de {summary.items.filter(i=>i.amount>0).length} pagados</span><b>{formatGs(summary.pending)} pendientes</b></div>
            <div className="track paid-track"><i style={{width:summary.planned?pctCss(1-summary.pending/summary.planned):0}}/></div>
            <Toggle title="Filtrar compromisos" items={['Todos','Por pagar','Cubiertos'].map(k=>[k,k])} value={scope} onChange={setScope}/>
            <ul className="checklist">{visibleItems.map(i=>{
              const status=commitmentStatus(i,month,data.today)
              const covered=status==='Cubierto'&&i.amount>0
              const reserve=reserves?.get(i.item_key)
              const managed=data.entries.some(e=>e.item_key===i.item_key && data.insights?.managed.includes(e.id))
              const canPay=data.insights && month<=today.slice(0,7) && (i.pending>0||covered||managed)
              const action=covered?'Volver a pendiente':'Marcar pagado'
              const label=covered?'Pagado':status==='Pendiente'?'':status
              return <li className={'debt'+(covered?' done':'')} key={i.item_key}>
                <button className="pay-row" disabled={!canPay} title={action} aria-label={action+' · '+i.name}
                  onClick={()=>setPayment({item:i,undo:i.pending===0,data})}>
                  <span className="tick">{covered?<Check/>:i.paid?<CircleDashed/>:null}</span>
                  <span className="debt-name"><b>{covered?<s>{i.name}</s>:i.name}</b>
                    <small className={status==='Vencido'?'minus':''}>{label?label+' · ':''}{dueLabel(i)}</small>
                    {i.paid>0&&i.paid!==i.amount&&<small>{formatGs(i.paid)} de {formatGs(i.amount)}</small>}
                  </span>
                  <span className="debt-sum"><b>{formatGs(covered?i.amount:i.pending)}</b>
                    {reserve&&i.pending>0&&<small className={reserve.missing?'minus':''}>{reserve.missing?'Falta reservar '+formatGs(reserve.missing):'Con cobertura'}</small>}
                  </span>
                </button>
                <button className="plain" title={'Editar '+i.name} aria-label={'Editar '+i.name} onClick={()=>edit(i)}><Pencil/></button>
                {managed&&i.pending>0&&<button className="text-button correction" onClick={()=>setPayment({item:i,undo:true,data})}>Corregir pago parcial</button>}
              </li>
            })}</ul>
            {!visibleItems.length&&<p className="empty">Sin compromisos en esta selección.</p>}
            <details className="coverage-details"><summary>Ver cobertura de tesorería</summary>
              {reserves?<div className="reserve-info">
                <div><span>Tesorería disponible</span><b>{formatGs(data.insights.treasury)}</b></div>
                <div><span>Presupuesto del mes</span><b>{formatGs(summary.planned)}</b></div>
                {summary.items.filter(i=>i.pending>0).map(i=><div key={i.item_key}><span>{i.name}</span><b>{formatGs(reserves.get(i.item_key).covered)} con cobertura</b></div>)}
                <div><span>Falta reservar</span><b>{formatGs(Math.max(0,summary.pending-data.insights.treasury))}</b></div>
                <small>Distribución sugerida por vencimiento. Excluye el efectivo en turno. Cada guaraní se asigna una sola vez.</small>
              </div>:<p>{currentMonth?'No se pudo consultar la tesorería. Actualizá para reintentar.':'La cobertura se muestra en el mes actual.'}</p>}
            </details>
            {!data.insights&&<p className="minus">Actualizá para poder registrar pagos.</p>}
          </section>
        </div>
        <FinanceInsights data={data} month={month}/>
      </div>}
    </div>
    {!loading&&summary&&<>
      {scenario&&<AdminModal open title="Simular el cierre" onClose={()=>setScenario(false)}><ClosingScenario model={model}/></AdminModal>}
      <div id="venta-diaria"><SalesPace month={month} data={data} schedule={schedule}/></div>
      <div className="finance-calculation"><SalesTrend trend={data.trend} data={data}/>
      <details className="fin-breakdown" open><summary>Ver cálculo de la meta</summary>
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

      </div>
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

    <MonthlyPlanPeriod key={month} month={month} onMonth={setMonth}/>
  </div>
}
