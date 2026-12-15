import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { ResellerApplications } from '../../components/ResellerApplications'
import { getResellerStatistics } from '../../lib/adminBusinessApi'
import { headers, periods, resellerSummary, visibleSellers } from '../../lib/resellerStatistics'
import { formatGs } from '../../lib/utils'
import { formatDateTimePy } from '../../lib/dateUtils'
import { ResellerOverview, ProfitBreakdown } from './ResellerOverview'
import '../../styles/resellerStatistics.css'

const pageSize = 10
const rangeFormat = new Intl.DateTimeFormat('es-PY',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})

export function ResellersAdmin() {
  const [params, setParams] = useSearchParams()
  const applications = params.get('solicitudes') === '1'
  const period = Object.hasOwn(periods, params.get('periodo')) ? params.get('periodo') : 'history'
  return <div className="admin-page ax-page cam-workspace">
    <div className="reseller-stats">
    <header className="rv-line rv-heading">
      <h1>Revendedores</h1>
      <nav aria-label="Revendedores">
        <Link to={applications ? '/admin/revendedores' : '?solicitudes=1'}>{applications?'Volver a revendedores':'Solicitudes'}</Link>
        <Link to="/admin/seguridad">Administrar accesos</Link>
        {!applications && <label className="rv-period">
          <CalendarDays size={17}/><span>{periods[period]}</span><ChevronDown size={15}/>
          <select value={period} aria-label="Período de ventas" onChange={e=>setParams({periodo:e.target.value},{replace:true})}>
            {Object.entries(periods).map(([key,title])=><option key={key} value={key}>{title}</option>)}
          </select>
        </label>}
      </nav>
    </header>
    {!applications && <ResellerDirectory key={period} period={period}/>}
    </div>
    {applications && <ResellerApplications/>}
  </div>
}

function ResellerDirectory({period}) {
  const [report, setReport] = useState(null)
  const [failure, setFailure] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(()=>{
    let live = true
    getResellerStatistics(period).then(data=>{
      if (!Array.isArray(data?.rows) || !data.first || !data.last || !data.trend) throw Error()
      if (live) setReport(data)
    }).catch(()=>{ if (live) setFailure(true) })
    return ()=>{live=false}
  },[period,retry])
  if (failure) return <p role="alert">No se pudieron cargar los revendedores. <button className="secondary-button"
    onClick={()=>{setFailure(false); setRetry(n=>n+1)}}>Reintentar</button></p>
  if (!report) return <p role="status">Cargando estadísticas…</p>

  const totals = resellerSummary(report.rows)
  return <>
    <div className="rv-date" role="status">
      <span>{rangeFormat.formatRange(new Date(report.first),new Date(report.last))}</span>
      <span>Pedidos entregados y cobrados</span>
    </div>
    <ResellerOverview report={report} totals={totals} period={period}/>
    <DirectoryList rows={report.rows}/>
  </>
}

function DirectoryList({rows}) {
  const [query, search] = useState('')
  const [group, filter] = useState('all')
  const [sort, changeSort] = useState('gross')
  const [ascending, setAscending] = useState(false)
  const [expanded, open] = useState(null)
  const [page, setPage] = useState(0)
  const visible = visibleSellers(rows,query,group,sort,ascending)
  const first = page*pageSize
  const withSales = rows.filter(r=>r.orders>0).length

  function move(n=0) {
    setPage(n)
    open(null)
  }
  function order(key, toggle) {
    setAscending(toggle && sort===key ? !ascending : key==='name')
    changeSort(key)
    move()
  }
  return <section aria-label="Detalle por revendedor">
    <div className="rv-line rv-section">
      <h2>Detalle por revendedor</h2>
      <div className="rv-filters">
        <label className="rv-ctrl">
          <Search size={17}/>
          <input type="search" placeholder="Buscar nombre o código" aria-label="Buscar nombre, código, teléfono, ciudad o correo"
            value={query} onChange={e=>{search(e.target.value); move()}}/>
        </label>
        <label className="rv-ctrl"><select aria-label="Filtrar revendedores" value={group} onChange={e=>{filter(e.target.value); move()}}>
          <option value="all">Todos ({rows.length})</option>
          <option value="sales">Con ventas ({withSales})</option>
          <option value="none">Sin ventas ({rows.length-withSales})</option>
        </select></label>
        <label className="rv-ctrl rv-tiny-sort"><select aria-label="Ordenar por" value={sort} onChange={e=>order(e.target.value,false)}>
          {Object.entries(headers).map(([key,title])=><option key={key} value={key}>{title} {key==='name'?'A–Z':'↓'}</option>)}
        </select></label>
      </div>
    </div>
    <div className="rv-list">
      <div className="rv-columns rv-row">
        {Object.entries(headers).map(([key,title])=><button key={key} type="button" aria-pressed={sort===key}
          onClick={()=>order(key,true)}>{title}{sort===key && (ascending?' ↑':' ↓')}</button>)}
      </div>
      {visible.slice(first,first+pageSize).map(row=>{
        const id = row.id || 'unassigned'
        return <SellerRow key={id} row={row} id={id} active={expanded===id} toggle={()=>open(expanded===id?null:id)}/>
      })}
      {!visible.length && <p className="rv-empty">{rows.length?'No hay revendedores para esta búsqueda.':'Todavía no hay revendedores.'}</p>}
      <footer className="rv-paging">
        <span role="status">{visible.length? (first+1)+'–'+Math.min(first+pageSize,visible.length)+' de '+visible.length+(visible.length===1?' revendedor':' revendedores') : 'Sin resultados'}</span>
        <button disabled={!page} aria-label="Página anterior" onClick={()=>move(page-1)}><ChevronLeft size={17}/></button>
        <button disabled={first+pageSize>=visible.length} aria-label="Página siguiente" onClick={()=>move(page+1)}><ChevronRight size={17}/></button>
      </footer>
    </div>
    <p className="rv-plain">La ganancia de revendedores incluye todas las comisiones generadas en el período, incluso las ya pagadas.</p>
  </section>
}

function SellerRow({row:r, id, active, toggle}) {
  const name = r.full_name?.trim() || (r.registered?'Sin nombre':'Sin cuenta actual')
  const initials = name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()
  const link = encodeURIComponent(r.reseller_code || name)
  const stats = r.orders+' '+(r.orders===1?'pedido':'pedidos')+' · '+r.units+' '+(r.units===1?'unidad':'unidades')
  return <div className="rv-one">
    <button type="button" aria-expanded={active} aria-controls={'rv-'+id} onClick={toggle} className="rv-row rv-entry"
      aria-label={name+', '+stats+', venta bruta '+formatGs(r.gross)+', neto Camaraza '+formatGs(r.net)+', comisión '+formatGs(r.earned)}>
      <span className="rv-name">
        <span className="rv-avatar" data-tone={id.charCodeAt(0)%4}>{initials}</span>
        <span><strong>{name}</strong><small>{r.reseller_code}{r.registered && !r.is_active && ' · Inactivo'}
          <span className="rv-mobile-id"> · {stats}</span></small></span>
      </span>
      <span className="rv-cell rv-units">{r.orders}</span><span className="rv-cell rv-units">{r.units}</span>
      {['gross','net','earned'].map(key=><span className={'rv-cell '+(key==='net'?(r.net<0?'rv-negative':'rv-green'):'')} key={key}>
        <em>{headers[key]}</em>{r.orders?formatGs(r[key]):'—'}
      </span>)}
      <ChevronRight size={17}/>
    </button>
    <div hidden={!active} id={'rv-'+id}>
      {active && <>
        {r.orders>0 && <ProfitBreakdown data={r}/>}
        {r.registered && <div className="rv-profile">
          <p>{[r.is_active?'Activo':'Inactivo', r.phone, r.city, r.email].filter(Boolean).join(' · ')}</p>
          <p>Comisiones sin pagar de todos los períodos <strong>{formatGs(r.pending)}</strong></p>
          {r.last_sale_at && <p>Último pedido creado el {formatDateTimePy(r.last_sale_at)}</p>}
          <div>
            <Link to={'/admin/ventas?revendedor='+r.id}>Ver pedidos</Link>
            <Link to={'/admin/comisiones?revendedor='+link}>Ver comisiones</Link>
            <Link to={'/admin/comisiones/pagos?estado=paid&revendedor='+r.id}>Historial de pagos</Link>
            <Link to={'/admin/seguridad?usuario='+r.id}>Administrar acceso</Link>
          </div>
        </div>}
      </>}
    </div>
  </div>
}
