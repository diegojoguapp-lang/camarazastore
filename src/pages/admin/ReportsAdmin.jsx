import { useEffect, useRef, useState } from 'react'
import { AdminDataTable, AdminMetric, AdminPageHeader, MoneyCell } from '../../components/AdminUX'
import { getBusinessReport } from '../../lib/adminBusinessApi'
import { shiftDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { cancellationLabel } from '../../lib/businessOperations'
import '../../styles/business.css'

function exportReport(data) {
  const sections = [
    [['Canal','Entregados','Ingresos','Ganancia','Comisiones'], data.channels.map(r => [r.kind === 'direct' ? 'Minorista' : r.kind === 'wholesale' ? 'Mayorista' : 'Reventa', r.delivered_count, r.revenue, r.operating_profit, r.commissions_generated])],
    [['Producto','Unidades','Ingresos','Ganancia','Disponible'], data.products.map(r => [r.name,r.units,r.revenue,r.profit,r.stock])],
    [['Revendedor','Entregados','Ingresos','Comisiones'], (data.resellers || []).map(r => [r.name,r.delivered_count,r.revenue,r.commission])],
    [['Motivo de cancelación','Pedidos'], (data.cancellation_reasons || []).map(r => [cancellationLabel(r.reason),r.count])]
  ]
  const quote = value => {
    const raw = String(value ?? '')
    const safe = typeof value === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw
    return '"' + safe.replaceAll('"','""') + '"'
  }
  const csv = sections.map(([head,rows]) => [head,...rows].map(row => row.map(quote).join(';')).join('\r\n')).join('\r\n\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = 'Camaraza-' + data.date_from + '-' + data.date_to + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const metrics = {
  Ventas: [['delivered_count','Pedidos entregados'],['cancelled_count','Cancelados'],['revenue','Ventas',true],['average','Ticket promedio',true]],
  Rentabilidad: [['operating_profit','Ganancia operativa',true],['expenses','Gastos operativos',true],['net_profit','Ganancia neta',true]],
  'Flujo de dinero': [['cash_income','Ingresos',true],['cash_expense','Egresos',true]]
}
function reportValue(data,key) {
  if (key==='average') return data.delivered_count ? Math.round(data.revenue/data.delivered_count) : 0
  return data[key] ?? 0
}

export function ReportsAdmin() {
  const [section,setSection] = useState('Ventas')
  const [previous,setPrevious] = useState(null)
  const [comparing,setComparing] = useState(false)
  const [filters, setFilters] = useState({ period: 'month', from: '', to: '' })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const request = useRef(0)
  async function load(next = filters) {
    const version = ++request.current
    setLoading(true)
    setPrevious(null); setComparing(false)
    setError('')
    try {
      const result = await getBusinessReport(next)
      if (version !== request.current) return
      setData(result)
      setFilters({ ...next, from: result.date_from, to: result.date_to })
      if (result.date_from && result.date_to) {
        const days = Math.round((Date.parse(result.date_to) - Date.parse(result.date_from)) / 86400000) + 1
        const to = shiftDate(result.date_from,-1)
        setComparing(true)
        getBusinessReport({period:'custom',from:shiftDate(result.date_from,-days),to})
          .then(comparison=>{if (version===request.current) setPrevious(comparison)})
          .catch(()=>{if(version===request.current) setPrevious(null)})
          .finally(()=>{if(version===request.current) setComparing(false)})
      }
    } catch (err) { if (version === request.current) { setData(null); setError(err.message) } }
    finally { if (version === request.current) setLoading(false) }
  }
  useEffect(() => { load(); return () => { request.current += 1 } }, [])
  return <div className="admin-page ax-page business-page">
    <AdminPageHeader title="Reportes" actions={<button type="button" className="secondary-button" disabled={loading || !data} onClick={() => exportReport(data)}>Exportar período</button>} />
    <form className="business-toolbar" onSubmit={e => { e.preventDefault(); load() }}>
      <label>Periodo<select value={filters.period} onChange={e => {
        const next = { ...filters, period: e.target.value }; setFilters(next)
        if (next.period !== 'custom') load(next)
      }}><option value="today">Hoy</option><option value="week">Esta semana</option><option value="month">Este mes</option><option value="custom">Rango personalizado</option></select></label>
      {filters.period === 'custom' && <><label>Desde<input type="date" required value={filters.from} onChange={e=>setFilters({...filters,from:e.target.value})}/></label><label>Hasta<input type="date" required min={filters.from} value={filters.to} onChange={e=>setFilters({...filters,to:e.target.value})}/></label><button className="primary-button" disabled={loading}>Aplicar</button></>}
    </form>
    {error && <div role="alert" className="error-box">{error}</div>}
    {loading && <div className="business-loading">Cargando reportes...</div>}
    {!loading && data && <>
      <nav className="desk-tabs" aria-label="Tipo de reporte">{['Ventas','Rentabilidad','Flujo de dinero'].map(view=><button key={view} aria-pressed={view===section} onClick={()=>setSection(view)}>{view}</button>)}</nav>
      <p className="desk-period">{comparing ? 'Consultando el período anterior…' : previous ? 'Comparación con el período del '+formatDatePy(previous.date_from)+' al '+formatDatePy(previous.date_to) : 'Sin datos de comparación.'}</p>
      <div className="ax-metric-grid">{metrics[section].map(([key,label,money])=>{
        const value = reportValue(data,key)
        const prior = previous && reportValue(previous,key)
        return <AdminMetric key={key} label={label} value={money ? <MoneyCell value={value}/> : value}
          hint={previous && <>Anterior · {money ? <MoneyCell value={prior}/> : prior}</>}/>
      })}</div>
      {section==='Flujo de dinero' ? <a href="/admin/finanzas?vista=movimientos">Ver movimientos</a> : <>
      <section className="business-section"><h2>Ventas por canal</h2><AdminDataTable rows={data.channels} columns={[
        {key:'kind',label:'Canal',render:r=>r.kind === 'wholesale' ? 'Mayoristas' : r.kind === 'direct' ? 'Cliente final' : 'Revendedores'},
        {key:'delivered_count',label:'Entregados'},
        {key:'revenue',label:'Facturacion',render:r=><MoneyCell value={r.revenue}/>},
        {key:'operating_profit',label:'Ganancia',render:r=><MoneyCell value={r.operating_profit}/>},
        {key:'commissions_generated',label:'Comisiones',render:r=><MoneyCell value={r.commissions_generated}/>}
      ]}/></section>
      <section className="business-section"><h2>Rendimiento por producto</h2><AdminDataTable searchLabel="Buscar producto" searchText={r=>r.name} rows={data.products} columns={[
        {key:'name',label:'Producto'}, {key:'units',label:'Unidades entregadas'},
        {key:'revenue',label:'Facturacion',render:r=><MoneyCell value={r.revenue}/>},
        {key:'profit',label:'Ganancia',render:r=><MoneyCell value={r.profit}/>},
        {key:'stock',label:'Stock disponible'}, {key:'units_30',label:'Vendidas ultimos 30 dias'}
      ]}/></section>
      <section className="business-section"><h2>Revendedores del periodo</h2><AdminDataTable searchLabel="Buscar revendedor" searchText={r=>r.name} rows={data.resellers || []} columns={[
        {key:'name',label:'Revendedor'}, {key:'delivered_count',label:'Entregados'},
        {key:'revenue',label:'Facturacion',render:r=><MoneyCell value={r.revenue}/>},
        {key:'commission',label:'Comision generada',render:r=><MoneyCell value={r.commission}/>}
      ]}/></section>
      <section className="business-section"><h2>Motivos de cancelacion</h2><p>Tasa: {data.cancellation_rate || 0}%</p><AdminDataTable rows={data.cancellation_reasons} columns={[{key:'reason',label:'Motivo',render:r=>cancellationLabel(r.reason)},{key:'count',label:'Cancelados'}]}/></section>
      </>}
    </>}
  </div>
}
