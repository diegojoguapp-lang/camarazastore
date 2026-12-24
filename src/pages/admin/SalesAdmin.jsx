import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Search, SlidersHorizontal } from 'lucide-react'
import { AdminDataTable, AdminPageHeader, MoneyCell } from '../../components/AdminUX'
import { FlexibleSale } from '../../components/FlexibleSale'
import { getAdminSales } from '../../lib/adminSalesApi'
import { canCollectPickup, customerType, saleCode } from '../../lib/businessOperations'
import { formatDatePy } from '../../lib/dateUtils'
import { businessDate, operationRange, shiftDate } from '../../lib/operationDates'
import { matchesWords } from '../../lib/recordSearch'
import { SALE_STATUSES, flexStatusLabels, fulfillmentTypeLabel, saleStatusLabel } from '../../lib/salesConstants'

const positions = new Map()
const periods = [['','Todas las fechas'],['today','Hoy'],['yesterday','Ayer'],['this_week','Esta semana'],['month','Este mes'],['custom','Elegir fechas']]
const originNames = { counter: 'Mostrador', web: 'Web' }

function paymentLabel(sale) {
  if (sale.flex_commercial) return flexStatusLabels(sale)[2]
  if (sale.status === 'returned') return 'Devuelto'
  if (sale.status === 'cancelled') return 'Cancelado'
  if (sale.status === 'delivered_paid' || sale.financial_income_movement_id) return 'Cobrado'
  return Number(sale.amount_received) > 0 ? 'Con anticipo' : 'Pendiente'
}

function productsLabel(sale) {
  const items = sale.items || []
  const first = items[0]?.product_name_snapshot || sale.product_name_snapshot || 'Producto'
  return items.length > 1 ? first + ' + ' + (items.length - 1) + ' más' : first
}

export function SalesAdmin() {
  const location = useLocation()
  const navigate = useNavigate()
  const [params,setParams] = useSearchParams()
  const term = location.state?.term || ''
  const period = params.get('fecha') || ''
  const status = params.get('estado') || ''
  const [advanced,setAdvanced] = useState(() => Boolean(params.get('tarifa') || params.get('origen') || params.get('revendedor') || params.get('ciudad') || params.get('producto')))
  const [sales,setSales] = useState([])
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(true)
  const [retry,setRetry] = useState(0)
  const [notice,setNotice] = useState('')
  function saved(result) {
    setNotice(saleCode({sale_number:result.number})+' guardado.'+(result.invoice_warning?' La factura quedó pendiente.':''))
    setRetry(n=>n+1)
  }
  useEffect(() => {
    let live = true
    setLoading(true)
    setError('')
    getAdminSales().then(rows => { if (live) setSales(rows) })
      .catch(err => { if (live) setError(err.message || 'No se pudieron cargar las ventas.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [retry])
  useEffect(() => {
    if (!loading && positions.has(location.key)) window.scrollTo(0,positions.get(location.key))
  }, [loading,location.key])

  function filter(key,value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key,value)
    else next.delete(key)
    setParams(next,{replace:true,state:location.state})
  }
  const visible = useMemo(() => {
    const today = businessDate()
    let {from,to} = operationRange(period,today)
    if (period === 'yesterday') from = to = shiftDate(today,-1)
    if (period === 'custom') { from = params.get('desde'); to = params.get('hasta') }
    return sales.filter(sale => {
      const date = sale.flex_commercial && sale.operation_date || (sale.created_at && businessDate(sale.created_at))
      return (params.get('cola') !== 'retiros' || canCollectPickup(sale)) &&
        (params.get('cola') !== 'regularizar' || sale.flex_warnings?.length>0) &&
        (!from || (date && date >= from)) && (!to || (date && date <= to)) &&
        (!status || sale.status === status) &&
        (!params.get('tarifa') || customerType(sale) === params.get('tarifa')) &&
        (!params.get('origen') || (sale.register_origin || 'unspecified') === params.get('origen')) &&
        (!params.get('revendedor') || sale.reseller_id === params.get('revendedor') || sale.reseller?.id === params.get('revendedor')) &&
        matchesWords(sale.customer_display_city || '',params.get('ciudad') || '') &&
        matchesWords([sale.product_name_snapshot,...sale.items.map(i=>i.product_name_snapshot)].join(' '),params.get('producto') || '') &&
        matchesWords([saleCode(sale),sale.web_request_id,sale.customer_display_name,sale.customer_display_phone,sale.customer_display_city,
          sale.reseller?.full_name,sale.reseller?.reseller_code,sale.product_name_snapshot,...sale.items.map(i=>i.product_name_snapshot),
          customerType(sale),originNames[sale.register_origin],paymentLabel(sale),saleStatusLabel(sale.status),...flexStatusLabels(sale)].join(' '),term)
    })
  },[sales,params,period,status,term])
  const resellers = useMemo(() => [...new Map(sales.filter(s=>s.reseller).map(s=>[s.reseller.id,s.reseller.full_name])).entries()]
    .sort((a,b)=>String(a[1]).localeCompare(String(b[1]))),[sales])
  const columns = [
    {key:'number',label:'Pedido',render:s=><div className="desk-cell">
      <Link to={'/admin/ventas/'+s.id} state={{fromSales:true}} onClick={()=>{
        if (positions.size > 50) positions.clear()
        positions.set(location.key,window.scrollY)
      }}>{saleCode(s)}</Link><small>{s.flex_commercial && s.operation_date ? formatDatePy(s.operation_date) : formatDatePy(s.created_at,{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})}</small></div>},
    {key:'customer',label:'Cliente y producto',render:s=><div className="desk-cell"><strong>{s.customer_display_name || 'Consumidor final'}</strong><small>{productsLabel(s)}</small></div>},
    {key:'delivery',label:'Entrega',render:s=><div className="desk-cell">{s.fulfillment_type === 'pickup' ? 'Retiro' : fulfillmentTypeLabel(s.fulfillment_type)}
      <small>{s.flex_commercial ? flexStatusLabels(s).slice(0,2).join(' · ') : saleStatusLabel(s.status)}</small>
      {!!s.flex_warnings?.length && <small title={s.flex_warnings.join(' · ')} style={{background:'#fff5cd',color:'#705117',padding:'3px 6px',borderRadius:5}}>Por regularizar · {s.flex_warnings.length}</small>}</div>},
    {key:'payment',label:'Cobro',render:s=><span className={s.flex_financial==='paid' || paymentLabel(s) === 'Cobrado' ? 'desk-paid' : ''}>{paymentLabel(s)}</span>},
    {key:'total',label:'Total',align:'right',render:s=><MoneyCell value={s.total_collected ?? s.product_sale_price}/>},
    {key:'actions',label:'Acciones',render:s=><FlexibleSale saleId={s.id} label="Editar pedido" className="secondary-button" onSaved={saved}/>},
  ]
  return <div className="admin-page ax-page sales-workspace cam-workspace">
    <AdminPageHeader title="Ventas" actions={<>
      <FlexibleSale label="+ Venta rápida" className="primary-button" onSaved={saved}/>
      <Link className="secondary-button" to="/admin/ventas/nueva"><Plus size={16}/> Crear pedido</Link>
    </>}/>
    {notice && <div className="toast" role="status">{notice}</div>}
    <div className="cam-tabs" role="group" aria-label="Vista de pedidos">
      <button type="button" aria-pressed={!params.get('cola')} onClick={()=>filter('cola','')}>Todos los pedidos</button>
      <button type="button" aria-pressed={params.get('cola') === 'retiros'} onClick={()=>filter('cola','retiros')}>Retiros por cobrar</button>
      <button type="button" aria-pressed={params.get('cola') === 'regularizar'} onClick={()=>filter('cola','regularizar')}>Por regularizar · {sales.filter(s=>s.flex_warnings?.length>0).length}</button>
    </div>
    <div className="desk-sales-tools">
      <label className="desk-search"><Search size={17}/><input type="search" aria-label="Buscar pedidos" placeholder="Buscar pedido, cliente, celular o producto" value={term}
        onChange={e=>navigate(location.pathname+location.search,{replace:true,state:{...location.state,term:e.target.value}})}/></label>
      <label>Fecha<select value={period} onChange={e=>filter('fecha',e.target.value)}>{periods.map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
      <label>Estado<select value={status} onChange={e=>filter('estado',e.target.value)}><option value="">Todos</option>{SALE_STATUSES.map(k=><option value={k} key={k}>{saleStatusLabel(k)}</option>)}</select></label>
      <button className="secondary-button" aria-expanded={advanced} onClick={()=>setAdvanced(!advanced)}><SlidersHorizontal size={15}/> Filtros</button>
    </div>
    {period==='custom' && <div className="desk-filters"><label>Desde<input type="date" value={params.get('desde')||''} max={params.get('hasta')||undefined} onChange={e=>filter('desde',e.target.value)}/></label>
      <label>Hasta<input type="date" min={params.get('desde')||undefined} value={params.get('hasta')||''} onChange={e=>filter('hasta',e.target.value)}/></label></div>}
    {advanced && <div className="desk-filters">
      <label>Tarifa<select value={params.get('tarifa')||''} onChange={e=>filter('tarifa',e.target.value)}><option value="">Todas</option>{['Cliente final','Mayorista','Revendedor'].map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Origen<select value={params.get('origen')||''} onChange={e=>filter('origen',e.target.value)}><option value="">Todos</option><option value="counter">Mostrador</option><option value="web">Web</option><option value="unspecified">Sin origen registrado</option></select></label>
      <label>Revendedor<select value={params.get('revendedor')||''} onChange={e=>filter('revendedor',e.target.value)}><option value="">Todos</option>{resellers.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      <label>Ciudad<input value={params.get('ciudad')||''} onChange={e=>filter('ciudad',e.target.value)}/></label>
      <label>Producto<input value={params.get('producto')||''} onChange={e=>filter('producto',e.target.value)}/></label>
    </div>}
    {(params.size>0 || term) && <div><button className="desk-text-action" onClick={()=>setParams({},{replace:true,state:null})}>Limpiar búsqueda y filtros</button></div>}
    {error ? <p className="error-box" role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Reintentar</button></p> :
      <AdminDataTable columns={columns} rows={visible} loading={loading} empty="No hay pedidos para esta búsqueda."/>}
    {!loading && !error && <footer className="desk-sales-foot"><span>{visible.length} {visible.length===1?'pedido':'pedidos'}</span>
      <details><summary>Totales de la selección</summary><dl><div><dt>Comisiones</dt><dd><MoneyCell value={visible.reduce((n,s)=>n+Number(s.reseller_commission||0),0)}/></dd></div>
      <div><dt>Ganancia neta</dt><dd><MoneyCell value={visible.reduce((n,s)=>n+Number(s.camaraza_net_profit||0),0)}/></dd></div></dl></details></footer>}
  </div>
}
