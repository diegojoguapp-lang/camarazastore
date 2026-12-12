import { useState } from 'react'
import { CalendarDays, ChartNoAxesColumnIncreasing, Layers, Store } from 'lucide-react'
import { daysOfStock } from '../../lib/monthlyInsights'
import { operationRange,shiftDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { matchesWords } from '../../lib/recordSearch'
import './financeInsights.css'

const num=new Intl.NumberFormat('es-PY',{maximumFractionDigits:1})
const rate=new Intl.NumberFormat('es-PY',{maximumFractionDigits:2})
const shortDate=d=>formatDatePy(d,{day:'numeric',month:'short'})
const cash=n=>formatGs(Math.round(n))

export function MonthProgress({month,today,onToday,profit,target}) {
  const current=today.slice(0,7)
  const days=Number(operationRange('month',month+'-01').to.slice(-2))
  const position=month===current?Number(today.slice(-2)):month<current?days:0
  const name=formatDatePy(month+'-01',{month:'long',year:'numeric'})
  return <section className="ins-month fin-paper"><div><CalendarDays size={19}/><div><span>{month===current?'Mes actual':month<current?'Mes cerrado':'Mes próximo'}</span>
    <h2>{name}</h2></div></div><div className="ins-calendar"><div><b>{month===current?'Día '+position+' de '+days:position+' de '+days+' días'}</b>
    <span>{month===current?'Hoy, '+formatDatePy(today,{weekday:'long',day:'numeric',month:'long'}):
      'Hoy, '+formatDatePy(today,{day:'numeric',month:'long',year:'numeric'})}</span></div>
    <div className="ins-days" aria-hidden="true">{Array.from({length:days},(_,i)=><i key={i} className={i+1<=position?'elapsed':''} data-today={i+1===position && current===month}/>)}</div>
    <div className="ins-comparison"><span>Calendario <b>{num.format(position*100/days)} %</b></span>
      <span>Ganancia para cubrir gastos y meta <b>{num.format(profit*100/target)} %</b></span></div>
    <progress className="ins-profit-progress" aria-label="Ganancia para cubrir gastos y meta" max={target} value={Math.max(0,profit)}/>
    </div>{current!==month && <button className="secondary-button" onClick={()=>onToday(current)}>Volver al mes actual</button>}</section>
}

function Bar({value,max}) {
  return <span aria-hidden="true" className={'ins-bar'+(value<0?' loss':'')}><i style={{width:(max>0?Math.min(100,Math.abs(value)*100/max):0)+'%'}}/></span>
}

const modes=[['products','Productos',ChartNoAxesColumnIncreasing],['stock','Stock',Layers],['channels','Canales',Store]]
export function FinanceInsights({insights,month}) {
  const [mode,setMode]=useState('products')
  const [search,setSearch]=useState('')
  const [limit,setLimit]=useState(8)
  if (!insights) return <section className="fin-paper ins-panel" id="analisis-financiero"><h2>Productos, stock y canales</h2><p>Los indicadores no están disponibles. Actualizá las ventas para reintentar.</p></section>
  const {products,channels,today}=insights
  const stock=mode==='stock'
  const byProfit=(a,b)=>b.profit-a.profit || b.units-a.units || a.name.localeCompare(b.name,'es')
  const coverageGroup=r=>r.stock==null?3:r.units30>0?0:r.stock<=0?1:2
  const byCover=(a,b)=>coverageGroup(a)-coverageGroup(b) || (daysOfStock(a)??Infinity)-(daysOfStock(b)??Infinity) || byProfit(a,b)
  const rows=products.filter(r=>(stock?r.active || r.units30>0:r.units>0) && matchesWords(r.name,search)).sort(stock?byCover:byProfit)
  const maximum=Math.max(1,...products.map(r=>Math.abs(r.profit)))
  const recorded=new Map(channels.map(r=>[r.channel,r]))
  const channelRows=['Caja','Tienda web','Reventa','Mayorista','Venta directa']
    .map(channel=>recorded.get(channel) ?? {channel,profit:0,gross:0,orders:0,returns:0})
    .sort((a,b)=>Number(b.orders>0)-Number(a.orders>0) || b.profit-a.profit || b.orders-a.orders || a.channel.localeCompare(b.channel))
  const selling=channelRows.filter(r=>r.orders>0)
  const leaders=selling.filter(r=>r.profit===selling[0]?.profit)
  const channelPeak=Math.max(1,...channels.map(r=>Math.abs(r.profit)))
  const period=formatDatePy(month+'-01',{month:'long',year:'numeric'})
  const footprint=shortDate(shiftDate(today,-29))+' – '+shortDate(today)
  return <section className="fin-paper ins-panel" id="analisis-financiero"><header className="fin-section-head"><h2>Productos, stock y canales</h2>
    <div className="fin-switch" role="group" aria-label="Indicador comercial">{modes.map(([key,label,Icon])=><button key={key} aria-pressed={key===mode}
      onClick={()=>{setMode(key);setSearch('');setLimit(8)}}><Icon size={14}/>{label}</button>)}</div></header>
    <div className="ins-title"><div><h3>{stock?'Días de stock disponibles':mode==='channels'?'Ganancia por canal':'Ranking por ganancia'}</h3>
      <p>{stock?'Stock disponible hoy ÷ venta diaria promedio de los últimos 30 días · '+footprint+'. Primero aparecen los productos con ventas recientes.':
        mode==='channels'?'Ventas entregadas y cobradas en '+period+' · ganancia después de costo y comisión, antes de gastos generales.':
        'Ganancia aportada por cada producto en '+period+', después de mercadería y comisiones.'}</p></div>
      {mode!=='channels' && <input type="search" value={search} aria-label="Buscar producto en finanzas" placeholder="Buscar producto" onChange={e=>{setSearch(e.target.value);setLimit(8)}}/>}</div>
    {mode==='channels' && leaders.length>0 && <div className="ins-leader"><span>Mayor ganancia de ventas</span><b>{leaders.map(r=>r.channel).join(' y ')}</b><strong>{cash(leaders[0].profit)}{leaders.length>1?' por canal':''}</strong></div>}
    {mode==='channels'?<div className="ins-scroll" tabIndex="0" role="region" aria-label="Comparación de canales"><table><thead><tr>
      {['Canal','Ganancia','Pedidos','Ticket medio','Por cada 100.000 Gs. vendidos','Devoluciones¹'].map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
      <tbody>{channelRows.map(r=><tr key={r.channel}><th scope="row">{r.channel}</th><td><b>{cash(r.profit)}</b><Bar value={r.profit} max={channelPeak}/></td>
        <td>{r.orders}</td><td>{r.orders?cash(r.gross/r.orders):'—'}</td><td>{r.gross>0?cash(r.profit*100000/r.gross):'—'}</td><td>{r.returns}</td></tr>)}</tbody></table>
      {!channels.length && <p className="fin-empty">Sin ventas cobradas ni devoluciones en el mes.</p>}
      <p className="ins-note">¹ Pedidos devueltos durante el mes. Ticket y margen usan ventas de mercadería sin delivery.</p>
    </div>:<><div className="ins-scroll" tabIndex="0" role="region" aria-label={stock?'Cobertura de inventario':'Productos por ganancia'}><table><thead><tr>
      {(stock?['Producto','Disponible hoy','Unidades en 30 días','Ritmo diario','Cobertura estimada']:['Producto','Ganancia total','Unidades','Ganancia por unidad','Venta bruta']).map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
      <tbody>{rows.slice(0,limit).map(r=>{
        const cover=daysOfStock(r)
        return <tr key={r.id ?? r.name}><th scope="row">{r.name}</th>{stock?<><td>{r.stock??'—'}</td><td>{r.units30}</td><td>{rate.format(r.units30/30)}</td>
          <td><b>{cover===null?(r.stock===null?'Sin control':'Sin ventas recientes'):cover===0?'Agotado':cover>0 && cover<1?'Menos de 1 día':num.format(cover)+' días'}</b>
            {cover!==null && <Bar value={cover} max={30}/>}</td></>:
          <><td><b>{cash(r.profit)}</b><Bar value={r.profit} max={maximum}/></td><td>{r.units}</td><td>{cash(r.profit/r.units)}</td><td>{cash(r.gross)}</td></>}</tr>
      })}</tbody></table></div>
      {!rows.length && <p className="fin-empty">{search?'Ningún producto coincide con la búsqueda.':stock?'Sin productos para consultar.':'Sin unidades entregadas y cobradas en este mes.'}</p>}
      {rows.length>0 && <div className="ins-foot"><small>{Math.min(limit,rows.length)} de {rows.length} productos{stock?' · La barra completa representa 30 días.':''}</small>
        {rows.length>limit && <button className="secondary-button" onClick={()=>setLimit(limit+25)}>Ver más productos</button>}</div>}</>}
  </section>
}
