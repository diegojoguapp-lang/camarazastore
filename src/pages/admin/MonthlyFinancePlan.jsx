import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RefreshCw } from 'lucide-react'
import { AdminDataTable, AdminMetric, AdminModal, AdminPageHeader } from '../../components/AdminUX'
import { assignPlanPayment, getMonthlyFinancePlan, saveFinanceCommitment } from '../../lib/monthlyFinanceApi'
import { commitmentStatus, monthlyCashGoal, monthlyFinanceSummary } from '../../lib/monthlyFinancePlan'
import { businessDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import '../../styles/business.css'
import './monthlyFinancePlan.css'

function dueLabel(item) {
  if (!item.due_by) return 'Sin fecha'
  return item.due_from && item.due_from !== item.due_by ? 'Del ' + item.due_from + ' al ' + item.due_by : 'Día ' + item.due_by
}

function MonthlyPlanPeriod({ month }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(null)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [schedule, setSchedule] = useState('all')
  const version = useRef(0)

  const load = useCallback(async () => {
    const token = ++version.current
    setLoading(true)
    setError('')
    try {
      const result = await getMonthlyFinancePlan(month)
      if (token === version.current) setData(result)
    } catch (err) {
      if (token === version.current) { setData(null); setError(err.message) }
    } finally {
      if (token === version.current) setLoading(false)
    }
  }, [month])
  useEffect(() => { load() }, [load])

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
  const amt = value => value === null ? 'Sin estimación' : formatGs(value)
  return <>
    <div className="plan-tools">
      <label>Días de venta<select value={schedule} onChange={e => setSchedule(e.target.value)}>
        <option value="all">Todos los días</option><option value="mon-sat">Lunes a sábado</option><option value="mon-fri">Lunes a viernes</option>
      </select></label>
      <button className="secondary-button" disabled={loading || busy} onClick={load}><RefreshCw size={15}/> Actualizar ventas</button>
    </div>
    {error && <div role="alert" className="error-box">{error}</div>}
    {notice && <p role="status">{notice}</p>}
    {loading && <p role="status">Consultando ventas y compromisos…</p>}
    {!loading && summary && <>
      <section className="plan-highlight" aria-label="Venta diaria necesaria">
        <div><h2>Falta vender por día</h2><strong>{amt(summary.dailySales)}</strong></div>
        <p>{summary.gap === 0 ? 'Meta cubierta para este mes.' : summary.days === 0 ? 'Sin días de venta restantes en el período.' :
          summary.margin === null ? 'Todavía no hay ventas de referencia para estimar el margen.' :
          summary.margin <= 0 ? 'El margen real debe ser positivo para estimar las ventas necesarias.' :
          'Para los ' + summary.days + ' días de venta restantes, incluido hoy si corresponde.'}</p>
      </section>
      <div className="ax-metric-grid">
        <AdminMetric label="Ventas que faltan en el mes" value={amt(summary.remainingSales)}/>
        <AdminMetric label="Ganancia que falta para la meta" value={formatGs(summary.gap)}/>
        <AdminMetric label="Disponible tras cubrir el mes" value={formatGs(summary.free)}/>
      </div>
      <section className="business-section"><h2>Ventas reales y gastos del mes</h2>
        <dl className="business-facts">
          {[
            ['Ventas entregadas y cobradas',formatGs(data.revenue)],['Ganancia de esas ventas',formatGs(data.contribution)],
            ['Margen de referencia',summary.margin === null ? 'Sin datos' : summary.margin.toLocaleString('es-PY',{style:'percent',maximumFractionDigits:2})],
            ['Egresos registrados',formatGs(summary.posted)],['Compromisos por cubrir',formatGs(summary.pending)],
            ['Meta libre del mes',formatGs(monthlyCashGoal)]
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <p>La ganancia de las ventas ya descuenta mercadería y comisiones. Para estimar el disponible se restan los egresos registrados y el saldo pendiente de los compromisos.</p>
        <p>{summary.reference ? 'Sin pedidos entregados en el mes. La referencia toma hasta 30 días anteriores al período o al último día transcurrido.' :
          'La proyección usa el margen de los pedidos entregados y pagados de este mes.'}</p>
      </section>
      <section className="business-section">
        <div className="plan-heading"><h2>Deudas y gastos mensuales</h2><button className="primary-button" onClick={() => edit(null)}><Plus size={16}/> Agregar compromiso</button></div>
        <p>Previsto para el mes: <strong>{formatGs(summary.planned)}</strong></p>
        <AdminDataTable rows={summary.items} getKey={i => i.item_key} empty="Todavía no hay compromisos para este mes." columns={[
          {key:'name',label:'Concepto'}, {key:'pending',label:'Por pagar',align:'right',render:i => formatGs(i.pending)},
          {key:'due',label:'Vencimiento',render:dueLabel}, {key:'amount',label:'Previsto',align:'right',render:i => formatGs(i.amount)},
          {key:'paid',label:'Pagado',align:'right',render:i => formatGs(i.paid)},
          {key:'status',label:'Estado',render:i => commitmentStatus(i,month,data.today)},
          {key:'actions',label:'Acciones',render:i => <button type="button" className="secondary-button" aria-label={'Editar ' + i.name} onClick={() => edit(i)}>Editar</button>}
        ]}/>
      </section>
      <section className="business-section">
        <div className="plan-heading"><h2>Pagos registrados</h2><Link className="secondary-button" to="/admin/gastos">Registrar gasto</Link></div>
        <p>Asigná cada gasto o egreso manual a su compromiso para descontarlo del saldo pendiente. Dejá los gastos adicionales como «Fuera del presupuesto».</p>
        <AdminDataTable rows={data.entries} getKey={e => e.kind + e.id} empty="Sin pagos registrados en el período." columns={[
          {key:'description',label:'Descripción'}, {key:'day',label:'Fecha',render:e => formatDatePy(e.day)},
          {key:'amount',label:'Importe',align:'right',render:e => formatGs(e.amount)},
          {key:'action',label:'Corresponde a',render:e => <select aria-label={'Asignar ' + e.description} disabled={busy}
            value={e.item_key || ''} onChange={event => assign(e,event.target.value)}>
            <option value="">Fuera del presupuesto</option>{data.items.map(i => <option key={i.item_key} value={i.item_key}>{i.name}</option>)}
          </select>}
        ]}/>
      </section>
    </>}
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
  return <div className="admin-page ax-page business-page cam-workspace monthly-plan">
    <AdminPageHeader eyebrow="Finanzas" title="Meta mensual" actions={<label>Mes del plan<input type="month" required value={month}
      onChange={e => { if (/^\d{4}-\d{2}$/.test(e.target.value)) setMonth(e.target.value) }}/></label>}/>
    <nav className="cam-tabs" aria-label="Vistas de finanzas"><Link to="/admin/finanzas">Cuentas</Link><Link to="/admin/finanzas?vista=movimientos">Movimientos</Link><Link to="/admin/meta-mensual" aria-current="page">Meta mensual</Link></nav>
    <MonthlyPlanPeriod key={month} month={month}/>
  </div>
}
