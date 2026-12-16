import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, CalendarDays, Copy, PackagePlus, RefreshCw, Search } from 'lucide-react'
import { businessDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { matchesWords } from '../../lib/recordSearch'
import { sum } from '../../lib/reportModel'
import { imageFallback } from '../../lib/utils'
import { filterRestock, purchasePrefill, ranges, shoppingList, tradeRange, validRange } from '../../lib/dailyTrade'
import { loadProfit, loadRestock } from '../../lib/dailyTradeApi'
import { count, gs, range } from './reportFormat'
import { MerchDrawer } from './Merchandise'
import { PurchaseForm } from './PurchaseForm'
import './dailyTrade.css'

const units = n => count(n)+(n===1?' unidad':' unidades')
const signed = n => (n>0?'+':'')+gs(n)
const color = n => n<0?'dt-negative':n>0?'dt-positive':''
const dateLabel = ({from,to}) => range({date_from:from,date_to:to})

function TradePage({title,load,view:View}) {
  const [params,setParams] = useSearchParams()
  const [snapshot,setSnapshot] = useState({})
  const [revision,refresh] = useState(0)
  const [custom,showCustom] = useState(false)
  const [validation,setValidation] = useState('')
  const today = businessDate()
  const period = params.get('periodo') || 'today'
  const {from,to} = tradeRange(period,today,params.get('desde'),params.get('hasta'))
  const valid = validRange({from,to}) && to<=today
  const key = [title,from,to].join('/')
  const {data,error} = snapshot.key === key ? snapshot : {}
  const loading = valid && (snapshot.key !== key || snapshot.revision !== revision)
  useEffect(()=>{
    if (!valid) return
    let stale = false
    load({from,to}).then(data=>{
      if (!stale) setSnapshot({key,revision,data})
    }).catch(err=>{
      if (!stale) setSnapshot({key,revision,error:err instanceof Error ? err.message : 'No se pudieron cargar los datos.'})
    })
    return ()=>{ stale=true }
  },[load,key,revision,from,to,valid])

  function choose(id) {
    setValidation('')
    showCustom(id==='custom')
    if (id!=='custom') setParams(id==='today'?{}:{periodo:id},{replace:true})
  }
  function apply(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const start = form.get('desde'), end = form.get('hasta')
    if (!validRange({from:start,to:end}) || end>today) {
      setValidation('Elegí un período de hasta 367 días, sin fechas futuras.')
      return
    }
    setParams({periodo:'custom',desde:start,hasta:end},{replace:true})
    setValidation('')
    showCustom(false)
  }
  return <div className="admin-page ax-page cam-workspace mc dt-page">
    <header className="dt-title">
      <h1>{title}</h1>
      <div className="dt-stamp">
        {valid && <span><CalendarDays size={16}/>{dateLabel({from,to})}</span>}
        <button className="secondary-button" disabled={loading || !valid} onClick={()=>refresh(n=>n+1)}><RefreshCw size={15}/>{loading?'Actualizando…':'Actualizar'}</button>
      </div>
    </header>
    <div className="dt-period" role="group" aria-label="Período">
      {ranges.map(([id,label])=><button key={id} aria-pressed={period===id} onClick={()=>choose(id)}>{label}</button>)}
    </div>
    {custom && <form className="dt-dates" onSubmit={apply}>
      <label>Desde<input name="desde" type="date" required defaultValue={valid?from:today} max={today}/></label>
      <label>Hasta<input name="hasta" type="date" required defaultValue={valid?to:today} max={today}/></label>
      <button className="primary-button">Aplicar</button>
      <button type="button" className="secondary-button" onClick={()=>showCustom(false)}>Cancelar</button>
      {validation && <span role="alert">{validation}</span>}
    </form>}
    {!valid ? <p role="alert">Período inválido. Elegí otras fechas.</p>
      : error && !loading ? <p role="alert">{error} <button className="secondary-button" onClick={()=>refresh(n=>n+1)}>Reintentar</button></p>
      : !data ? <p className="dt-empty" role="status">Cargando {title.toLowerCase()}…</p>
      : <div aria-busy={loading} inert={loading?'':undefined}>
        <View key={from+to} data={data} dates={{from,to}} today={period==='today'} />
      </div>}
  </div>
}

function SearchBox({value,setValue,hint}) {
  return <label className="dt-search"><Search size={17}/>
    <input type="search" placeholder={hint} aria-label={hint} value={value} onChange={e=>setValue(e.target.value)}/>
  </label>
}

function Profits({data,today,dates}) {
  const [query,search] = useState('')
  const visible = data.orders.filter(o=>matchesWords([o.code,o.channel,o.products].join(' '),query))
  const blocks = [['Venta de productos',data.goods],['Costo de productos',-data.cost],
    ['Comisiones',-data.commission],['Ganancia operativa',data.operating],['Gastos',-data.expenses]]
  return <>
    <section className="dt-earnings" aria-label="Cálculo de ganancia">
      <div className="dt-result">
        <h2>Ganancia neta {today?'de hoy':'del período'}</h2>
        <strong className={color(data.net)}>{gs(data.net)}</strong>
        <p>{count(data.orders.length)} {data.orders.length===1?'pedido entregado':'pedidos entregados'} · {units(data.units)}</p>
      </div>
      <dl>{blocks.map(([label,value],i)=><div key={label} className={i===3?'dt-subtotal':''}>
        <dt>{label}</dt><dd className={value<0?'dt-negative':''}>{gs(value || 0)}</dd>
      </div>)}</dl>
    </section>
    <p className="dt-note">Se cuentan las ventas entregadas y cobradas por fecha de entrega. Se excluye el envío y se descuentan los gastos confirmados y los egresos manuales vigentes.</p>
    {data.missingCost>0 && <p className="dt-warning" role="status">Pedidos con productos sin costo registrado: {data.missingCost}. La ganancia puede estar sobreestimada.</p>}
    <div className="dt-tools"><h2>Ganancia por pedido</h2>
      <SearchBox value={query} setValue={search} hint="Pedido, producto o canal"/>
    </div>
    {!visible.length ? <p className="dt-empty">{query?'No hay coincidencias.':'No hubo ventas entregadas y cobradas en este período.'}</p>
      : <table className="dt-table dt-profit">
        <thead><tr><th>Pedido y productos</th><th>Canal</th><th>Venta</th><th>Costo</th><th>Comisión</th><th>Ganancia operativa</th></tr></thead>
        <tbody>{visible.map(o=><tr key={o.id}>
          <td><Link to={'/admin/ventas/'+o.id} state={{fromProfits:true}}>{o.code}<ArrowUpRight size={14}/></Link>
            <time dateTime={o.when}>{formatDatePy(o.when,dates.from===dates.to?{timeStyle:'short'}:{dateStyle:'short',timeStyle:'short'})}</time>
            <small>{o.products}</small>{o.missingCost && <small className="dt-negative">Revisar costo</small>}</td>
          <td data-label="Canal">{o.channel}</td>
          <td data-label="Venta">{gs(o.goods)}</td><td data-label="Costo">{gs(o.cost)}</td>
          <td data-label="Comisión">{gs(o.commission)}</td>
          <td data-label="Ganancia operativa"><b className={color(o.profit)}>{signed(o.profit)}</b></td>
        </tr>)}</tbody>
      </table>}
  </>
}

function SupplierList({group,prepare}) {
  const [copy,setCopy] = useState(null)
  const sold = sum(group.rows,'sold')
  const needed = sum(group.rows,'need')
  const missingCost = group.rows.some(r=>r.need && !r.cost)
  const estimate = group.rows.reduce((acc,row)=>acc+row.need*row.cost,0)
  const proposal = purchasePrefill(group)
  const list = shoppingList(group)
  async function copyList() {
    try {
      await navigator.clipboard.writeText(list)
      setCopy({list,ok:true})
    } catch { setCopy({list,ok:false}) }
  }
  return <section className="dt-group">
    <header>
      <div>
        <h2>{group.id==='none'?'Sin proveedor asignado':'Reposición de '+group.name}</h2>
        <p>{units(sold)} {sold===1?'vendida':'vendidas'} · <b>{count(needed)} por comprar</b>
          {needed>0 && (missingCost?' · Falta costo':' · '+gs(estimate)+' estimados')}</p>
      </div>
      {needed>0 && <div className="dt-actions">
        <button className="secondary-button" onClick={copyList}><Copy size={15}/>{copy?.list===list && copy.ok?'Lista copiada':'Copiar lista'}</button>
        {!!proposal.items.length && <button className="primary-button" onClick={()=>prepare(proposal)}><PackagePlus size={16}/>Preparar compra</button>}
      </div>}
    </header>
    {copy?.list===list && !copy.ok && <label>Seleccioná y copiá la lista<textarea readOnly value={list} onFocus={e=>e.target.select()}/></label>}
    <table className="dt-table dt-stock">
      <thead><tr><th>Producto</th><th>Vendidas</th><th>Repuestas</th><th>Por recibir</th><th>Disponibles</th><th>Por comprar</th><th>Costo estimado</th></tr></thead>
      <tbody>{group.rows.map(r=><tr key={r.key}>
        <td><div className="dt-item">
          <img loading="lazy" src={r.image || '/placeholder.svg'} onError={imageFallback} alt=""/>
          <div>{r.id?<Link to={'/admin/inventario/'+r.id}>{r.name}</Link>:r.name}
            <small>{r.sku || r.model}{r.sku && r.model && r.model!==r.sku?' · '+r.model:''}</small>
            {!r.canOrder && <small className="dt-negative">Fuera del catálogo activo. Se omite en la compra.</small>}
            {group.id==='none' && r.id && <Link className="dt-assign" to={'/admin/productos/'+r.id+'/editar'}>Asignar proveedor</Link>}
          </div>
        </div></td>
        <td data-label="Vendidas">{count(r.sold)}</td>
        <td data-label="Repuestas">{count(r.replaced)}</td>
        <td data-label="Por recibir">{count(r.planned)}</td>
        <td data-label="Disponibles" className={r.available===0?'dt-negative':''}>{count(r.available)}</td>
        <td data-label="Por comprar"><b className={r.need?'dt-positive':''}>{count(r.need)}</b></td>
        <td data-label="Costo estimado">{r.need && !r.cost?'Falta costo':gs(r.need*r.cost)}</td>
      </tr>)}</tbody>
    </table>
  </section>
}

function Replenishment({data,dates}) {
  const [supplier,choose] = useState('')
  const [query,search] = useState('')
  const [onlyNeeded,filter] = useState(false)
  const [proposal,prepare] = useState(null)
  const groups = filterRestock(data,supplier,query,onlyNeeded)
  const rows = groups.flatMap(g=>g.rows)
  const cost = rows.reduce((n,r)=>n+r.need*r.cost,0)
  const missing = rows.some(r=>r.need && !r.cost)
  const metrics = [['Unidades vendidas',count(sum(rows,'sold'))],['Por recibir',count(sum(rows,'planned'))],
    ['Por comprar',count(sum(rows,'need'))],['Compra estimada',missing?'Falta costo':gs(cost)]]
  return <>
    <div className="dt-tools dt-filters">
      <label>Proveedor<select value={supplier} onChange={e=>choose(e.target.value)}>
        <option value="">Todos los proveedores</option>
        {supplier && !data.some(g=>g.id===supplier) && <option value={supplier}>Proveedor sin ventas</option>}
        {data.map(g=><option key={g.id} value={g.id}>{g.name} ({g.sold})</option>)}
      </select></label>
      <SearchBox value={query} setValue={search} hint="Producto, código o proveedor"/>
      <label className="dt-check"><input type="checkbox" checked={onlyNeeded} onChange={e=>filter(e.target.checked)}/>Solo por comprar</label>
      {(supplier || query || onlyNeeded) && <button className="dt-clear" onClick={()=>{choose('');search('');filter(false)}}>Limpiar</button>}
    </div>
    <dl className="dt-summary">
      {metrics.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <details className="dt-method"><summary>¿Cómo se calcula la reposición?</summary>
      <p>Se agrupan las unidades entregadas y cobradas por su proveedor actual. No cuentan las reservas, cancelaciones ni devoluciones.</p>
      <p>Se descuentan las entradas manuales y las compras recibidas después de vender, incluso si llegaron después del período. Cada entrada cubre primero las ventas más recientes. Los borradores por recibir se muestran aparte y también reducen la sugerencia.</p>
      <p>El disponible es el stock actual. La estimación usa el costo actual de las unidades por comprar. La lista y el borrador incluyen solo los productos filtrados que faltan reponer.</p>
    </details>
    {groups.length ? groups.map(group=><SupplierList key={group.id} group={group} prepare={prepare}/>)
      : <p className="dt-empty">{data.length?'No hay productos con estos filtros.':'No hubo ventas entregadas y cobradas en este período.'}</p>}
    {proposal && <MerchDrawer title="Preparar compra" onClose={()=>prepare(null)}>
      <PurchaseForm initialPurchase={{...proposal,notes:'Reposición · '+dateLabel(dates)}}/>
    </MerchDrawer>}
  </>
}

export function ProfitsAdmin() {
  return <TradePage title="Ganancias" load={loadProfit} view={Profits}/>
}
export function RestockAdmin() {
  return <TradePage title="Reposición" load={loadRestock} view={Replenishment}/>
}
