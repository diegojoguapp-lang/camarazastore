import { Proposals } from '../../logistics/Proposals'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { CompactPageHeader, OrderListItem } from '../../components/ResellerUX'
import { getMyOperationSales } from '../../lib/operationApi'
import { operationRange } from '../../lib/operationDates'
import { useBoard } from '../../logistics/ui'
import { SellerDispatch } from '../../logistics/SellerDispatch'
import { StoreRequests } from './PersonalStore'

const periods = [['today','Hoy'],['this_week','Esta semana'],['last_week','Semana anterior'],['month','Este mes'],['custom','Elegir fechas'],['all','Todas']]
const states = [['','Todos'],['confirmed','En coordinación'],['out_for_delivery','En camino'],['delivered_paid','Entregado'],['pending_contact','Pendiente'],['preparing','Preparando'],['cancelled','Cancelado'],['failed_delivery','Entrega fallida'],['returned','Devuelto']]

export function PanelSales() {
  const board=useBoard()
  const [params,setParams] = useSearchParams()
  const period = params.get('periodo') || 'this_week'
  const status = params.get('estado') || ''
  const search = params.get('buscar') || ''
  const page = Math.max(1,parseInt(params.get('pagina'),10) || 1)
  const {from,to} = period === 'custom' ? {from:params.get('desde') || '',to:params.get('hasta') || ''} : operationRange(period)
  const [result,setResult] = useState({rows:[],total:0})
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(true)
  const [retry,setRetry] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    if (from && to && from>to) {
      setError('La fecha de inicio debe ser anterior o igual a la fecha final.')
      setLoading(false)
      return
    }
    const timer = setTimeout(() => getMyOperationSales({from,to,status,search:search.trim().replace(/^PED-0*/i,''),offset:(page-1)*20})
      .then(data => { if (active) setResult(data) })
      .catch(err => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoading(false) }), 200)
    return () => {active = false; clearTimeout(timer)}
  }, [from,to,status,search,page,retry])

  function setFilter(key,value) {
    const next = new URLSearchParams(params)
    next.delete('pagina')
    if (key === 'periodo') { next.delete('desde'); next.delete('hasta') }
    if (value) next.set(key,value)
    else next.delete(key)
    setParams(next,{replace:true})
  }
  const clear = () => setParams({periodo:'all'},{replace:true})
  return <ResellerPanelLayout><div className="rx-page">
    <CompactPageHeader title="Mis ventas" />
    <Proposals b={board}/><SellerDispatch b={board}/>
    <StoreRequests/>
    <div className="ov-sale-filters">
      <label>Buscar pedido<input type="search" placeholder="N.º, producto o cliente" value={search} onChange={e=>setFilter('buscar',e.target.value)}/></label>
      <label>Período<select value={period} onChange={e=>setFilter('periodo',e.target.value)}>{periods.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Estado<select value={status} onChange={e=>setFilter('estado',e.target.value)}>{states.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {period === 'custom' && <>
        <label>Desde<input type="date" value={from} onChange={e=>setFilter('desde',e.target.value)}/></label>
        <label>Hasta<input type="date" value={to} onChange={e=>setFilter('hasta',e.target.value)}/></label>
      </>}
    </div>
    {error ? <div className="error-box" role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div> :
      loading ? <p role="status">Cargando ventas…</p> : <>
        <div className="rx-section-head">
          <span>{result.total === 1 ? '1 pedido' : result.total+' pedidos'}</span>
          {(period!=='all' || status || search) && <button className="rx-text" onClick={clear}>Ver todas las ventas</button>}
        </div>
        {[
          ['En coordinación',s=>!['delivered_paid','cancelled','returned','failed_delivery'].includes(s.status)],
          ['Entregadas y cobradas',s=>s.status==='delivered_paid'],
          ['Cancelaciones y devoluciones',s=>['cancelled','returned','failed_delivery'].includes(s.status)]
        ].map(([title,match])=>{
          const group=result.rows.filter(match)
          return group.length>0 && <section key={title} className="rx-order-list" aria-label={title}>
            <h2>{title}</h2>
            {group.map(sale=><OrderListItem key={sale.id} sale={sale} personal={board.data?.ownPickups?.some(p=>p.id===sale.id)} tracking={board.data?.jobs.find(j=>j.id===sale.id)}/>)}
          </section>
        })}
        {!result.rows.length && <p className="rx-empty">No encontramos pedidos con estos filtros.</p>}
        {(result.total>20 || page>1) && <nav className="ov-pagination" aria-label="Páginas">
          <button className="icon-button" aria-label="Página anterior" disabled={page===1} onClick={()=>setFilter('pagina',page-1)}><ChevronLeft/></button>
          <span>Página {page}</span>
          <button className="icon-button" aria-label="Página siguiente" disabled={page*20>=result.total} onClick={()=>setFilter('pagina',page+1)}><ChevronRight/></button>
        </nav>}
      </>}
  </div></ResellerPanelLayout>
}
