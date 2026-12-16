import { useMemo, useRef, useState } from 'react'
import { BarChart3, CalendarDays, ChevronDown, Download, TrendingUp, Wallet, X } from 'lucide-react'
import { periods, productRows, reportFilter } from '../../lib/reportModel'
import { formatReportRows, reportRows } from '../../lib/reportExport'
import { businessDate } from '../../lib/operationDates'
import { range } from './reportFormat'
import { useReports } from './useReports'
import { ReportTrend } from './ReportTrend'
import { ReportShare, ReportBreakdown, ReportSummary } from './ReportSummary'
import { ReportExtras, ReportResults } from './ReportResults'
import './reports.css'

const tabs = [['sales','Ventas',BarChart3],['profit','Rentabilidad',TrendingUp],['cash','Flujo de dinero',Wallet]]

function ExportPanel({data,previous,products,cash,onClose}) {
  const [csv,setCsv] = useState(false)
  const output = useRef(null)
  const rows = reportRows(data,previous,products,cash)
  function download() {
    const blob = new Blob(['\uFEFF',formatReportRows(rows,true)],{type:'text/csv;charset=utf-8'})
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'Camaraza-' + data.date_from + '-' + data.date_to + '.csv'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),2000)
  }
  return <section id="cr-export" className="cr-box">
    <div className="cr-tools"><h2>Vista previa · {range(data)}</h2>
      <div className="cr-acts">
        <div className="cr-mode">
          <button aria-pressed={!csv} onClick={()=>setCsv(false)}>Tabla</button>
          <button aria-pressed={csv} onClick={()=>setCsv(true)}>CSV</button>
        </div>
        <button onClick={()=>output.current.select()}>Seleccionar todo</button>
        <button className="cr-download" onClick={download}><Download className="cr-icon"/>Descargar CSV</button>
        <button onClick={onClose} aria-label="Cerrar exportación"><X className="cr-icon"/></button>
      </div>
    </div>
    <textarea ref={output} rows="6" readOnly aria-label="Datos para copiar" value={formatReportRows(rows,csv)}/>
  </section>
}

export function ReportsAdmin() {
  const [tab,setTab] = useState('sales')
  const [period,setPeriod] = useState('month')
  const [filter,setFilter] = useState({period:'month'})
  const [custom,setCustom] = useState({})
  const [compare,setCompare] = useState(true)
  const [expanded,setExpanded] = useState(false)
  const [exporting,setExporting] = useState(false)
  const flow = tab==='cash'
  const report = useReports(filter,flow)
  const {funds,error} = report
  const {cash,opening,closing,priorOpening,priorCash} = funds
  const data = report.data && (flow ? {...report.data,opening,closing} : report.data)
  const previous = compare && report.previous && (flow ? {...report.previous,opening:priorOpening,closing:opening} : report.previous)
  const products = useMemo(()=>report.data ? productRows(report.data,report.sales,report.photos) : [],
    [report.data,report.sales,report.photos])
  const detail = flow ? cash : report.sales
  const prior = flow ? priorCash : report.prior
  const customDirty = period==='custom' && (custom.from!==data?.date_from || custom.to!==data?.date_to)
  const pending = !data || report.sales===undefined || (compare && previous===undefined) ||
    (flow && (cash===undefined || opening===undefined || closing===undefined || (previous && priorOpening===undefined)))
  const warning = data && (detail===null || (flow && (opening===null || closing===null)) ||
    (compare && (previous===null || prior===null || (flow && priorOpening===null))))

  function load(next) {
    setExporting(false)
    setExpanded(false)
    setFilter({...next})
  }
  function choose(value) {
    setPeriod(value)
    setExporting(false)
    if (value==='custom') {
      const today = data?.business_date || businessDate()
      setCustom({from:data?.date_from || today,to:data?.date_to || today})
    } else load(reportFilter(value,data?.business_date))
  }
  function selectTab(value) {
    if (tab===value) return
    setExpanded(false)
    setExporting(false)
    setTab(value)
  }
  return <div className="admin-page ax-page cam-workspace">
    <div id="cz-reports"><div className="cr-app">
      <div className="cr-head">
        <h1>Reportes</h1>
        <label className="cr-pick"><CalendarDays className="cr-icon"/>
          <select value={period} aria-label="Período" onChange={e=>choose(e.target.value)}>
            {periods.map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select><ChevronDown className="cr-icon"/>
        </label>
        <button className="cr-primary" disabled={pending || customDirty} aria-expanded={exporting}
          aria-controls="cr-export" onClick={()=>setExporting(!exporting)}>
          <Download className="cr-icon"/>Exportar<span> período</span>
        </button>
      </div>
      {period==='custom' && <form className="cr-dates" onSubmit={e=>{e.preventDefault();load({period:'custom',...custom})}}>
        {['from','to'].map(key=><label key={key}>{key==='from'?'Desde':'Hasta'}
          <input type="date" required min={key==='to'?custom.from:undefined} value={custom[key]}
            onChange={e=>{setExporting(false);setCustom({...custom,[key]:e.target.value})}}/>
        </label>)}
        <button className="cr-primary">Aplicar</button>
      </form>}
      {error ? <div className="cr-notice" role="alert">{error}<button onClick={()=>load(filter)}>Reintentar</button></div>
        : !data ? <p role="status" className="cr-empty">Cargando reportes…</p> : <>
          <div className="cr-sub">
            <span><b>{range(data)}</b>{previous && <span> vs. {range(previous)}</span>}
              {compare && previous===undefined && ' · Consultando el período anterior…'}</span>
            <label className="cr-check"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/>Comparar períodos</label>
          </div>
          <nav className="cr-nav" aria-label="Tipo de reporte">
            {tabs.map(([key,label,Icon])=><button key={key} aria-pressed={tab===key} onClick={()=>selectTab(key)}>
              <Icon className="cr-icon"/>{label}</button>)}
          </nav>
          {warning && <div className="cr-notice" role="status">
            {compare && previous===null ? 'No se pudo consultar el período anterior.' : 'Faltan detalles por verificar. Actualizá para volver a consultar los datos.'}
            <button onClick={()=>load(filter)}>Actualizar</button>
          </div>}
          {exporting && <ExportPanel data={data} previous={previous} products={products} cash={flow?cash:null} onClose={()=>setExporting(false)}/>}
          <ReportSummary tab={tab} data={data} previous={previous}/>
          <div className="cr-duo">
            <ReportTrend tab={tab} data={data} previous={previous} detail={detail} prior={prior}/>
            <ReportShare key={tab} tab={tab} data={data} cash={cash} open={expanded} onToggle={()=>setExpanded(!expanded)}/>
          </div>
          {expanded && <ReportBreakdown data={data} flow={flow} onClose={()=>setExpanded(false)}/>}
          {(!flow || cash) && <ReportResults key={tab} tab={tab} rows={flow?cash.movements:products}/>}
          {flow ? <a className="cr-link" href="/admin/finanzas?vista=movimientos">Ver movimientos en Finanzas</a> : <>
            <p className="cr-caption">La facturación por producto excluye el envío. El stock es el disponible hoy y las ventas de 30 días se cuentan hasta hoy.</p>
            <ReportExtras data={data}/>
          </>}
        </>}
    </div></div>
  </div>
}
