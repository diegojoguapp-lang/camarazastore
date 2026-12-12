import { useState } from 'react'
import { daysOfStock } from '../../lib/monthlyInsights'
import { operationRange,shiftDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { matchesWords } from '../../lib/recordSearch'
import { addDays,datesBetween } from '../../lib/salesPace'
import { Toggle,shortDate,gs,pct,pctCss } from './FinanceVisuals'

const num=new Intl.NumberFormat('es-PY',{maximumFractionDigits:1})
const rate=new Intl.NumberFormat('es-PY',{maximumFractionDigits:2})
const modes=[['products','Productos'],['channels','Canales'],['stock','Stock'],['days','Por día']]

export function FinanceInsights({data,month}) {
  const {insights,today}=data
  const [mode,setMode]=useState('products')
  const [search,setSearch]=useState('')
  const [limit,setLimit]=useState(8)
  const stock=mode==='stock', daily=mode==='days', channel=mode==='channels'
  const {products=[],channels=[]}=insights||{}
  const byProfit=(a,b)=>b.profit-a.profit || b.units-a.units || a.name.localeCompare(b.name,'es')
  const coverageGroup=r=>r.stock==null?3:r.units30>0?0:r.stock<=0?1:2
  const byCover=(a,b)=>coverageGroup(a)-coverageGroup(b) || (daysOfStock(a)??Infinity)-(daysOfStock(b)??Infinity) || byProfit(a,b)

  const recorded=new Map(channels.map(r=>[r.channel,r]))
  const channelRows=[...new Set(['Caja','Tienda web','Reventa','Mayorista','Venta directa',...recorded.keys()])]
    .map(name=>recorded.get(name)??{channel:name,profit:0,gross:0,orders:0,returns:0})
    .sort((a,b)=>Number(b.orders>0)-Number(a.orders>0) || b.profit-a.profit || b.orders-a.orders || a.channel.localeCompare(b.channel))
  const selling=channelRows.filter(r=>r.orders>0)
  const leaders=selling.filter(r=>r.profit===selling[0]?.profit)
  const {from,to}=operationRange('month',month+'-01')
  const rows=daily?datesBetween(from,today<to?today:to).reverse().map(day=>({day,...(data.ledger?.[day]||addDays([]))})):
    channel?channelRows:products.filter(r=>(stock?r.active||r.units30>0:r.units>0)&&matchesWords(r.name,search)).sort(stock?byCover:byProfit)
  const maximum=stock?30:rows.reduce((max,r)=>Math.max(max,Math.abs(r.profit)),1)
  const headers=daily?['Día','Pedidos','Unidades','Venta bruta','Neto tras egresos','Ganancia de ventas']:
    stock?['Producto','Disponible hoy','Unidades en 30 días','Ritmo diario','Días restantes']:
    channel?['Canal','Pedidos','Ticket medio','Devoluciones','Margen','Ganancia']:
    ['Producto','Unidades','Por unidad','Venta bruta','Margen','Ganancia']
  const unavailable=daily?!data.ledger:!insights
  const period=formatDatePy(from,{month:'long',year:'numeric'})
  return <section className="paper tablebox compare ins-panel" id="analisis-financiero">
    <div className="boxhead"><h2>Rendimiento</h2>
      <Toggle title="Comparativa" items={modes} value={mode} onChange={k=>{setMode(k);setSearch('');setLimit(8)}}/></div>
    <div className="ins-context">
      <span>{stock?'Stock actual según las ventas del '+shortDate(shiftDate(today,-29))+' al '+shortDate(today)+'. Barra completa a los 30 días.':
        daily?'Ventas de mercadería sin delivery · '+period:channel?'Ganancia por canal · '+period:'Productos por ganancia · '+period}</span>
      {!channel&&!daily&&<input type="search" value={search} aria-label="Buscar producto en finanzas" placeholder="Buscar producto" onChange={e=>{setSearch(e.target.value);setLimit(8)}}/>}
    </div>
    {channel && leaders.length>0 && <div className="ins-leader"><span>{leaders[0].profit<0?'Menor pérdida':'Mayor ganancia'}</span><b>{leaders.map(r=>r.channel).join(' y ')}</b><strong>{gs(leaders[0].profit)}{leaders.length>1?' por canal':''}</strong></div>}
    {unavailable?<p className="empty">No se pudo consultar este indicador. Actualizá para reintentar.</p>:<>
      <div className="scroll"><table className={stock?'stock':''}><thead><tr>{headers.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{rows.slice(0,limit).map((r,index)=>{
          const value=stock?daysOfStock(r):r.profit
          const range=stock?value==null?(r.stock==null?'Sin control':'Sin ventas recientes'):value===0?'Agotado':value<1?'Menos de 1 día':num.format(value)+' días':gs(value)
          const fields=daily?[r.orders,r.units,gs(r.gross),gs(r.profit-r.spent)]:stock?[r.stock??'—',r.units30,rate.format(r.units30/30)]:
            channel?[r.orders,gs(r.orders?r.gross/r.orders:null),r.returns,pct(r.gross>0?r.profit/r.gross:null)]:
            [r.units,gs(r.profit/r.units),gs(r.gross),pct(r.gross>0?r.profit/r.gross:null)]
          return <tr key={r.id||r.name||r.channel||r.day}>
            <th scope="row">{daily?shortDate(r.day):<><small>{index+1}</small>{r.name||r.channel}</>}</th>
            {fields.map((v,i)=><td key={headers[i+1]} data-label={headers[i+1]}>{v}</td>)}
            <td data-label={headers.at(-1)}><span className={'rank'+(value!=null&&value<(stock?7:0)?' low':'')}>
              {value!=null&&<span className="track"><i style={{width:pctCss(Math.abs(value)/maximum)}}/></span>}{range}</span></td>
          </tr>
        })}</tbody>
      </table></div>
      {(!rows.length || (channel&&!channels.length))&&<p className="empty">{search?'Sin coincidencias para esta búsqueda.':'Sin actividad para mostrar.'}</p>}
      {rows.length>limit&&<button className="loadmore" onClick={()=>setLimit(limit+25)}>Ver más · {limit} de {rows.length}</button>}
      {!stock&&<p className="footnote">Ganancia después de mercadería y comisiones, antes de gastos generales.{channel?' Ticket y margen sin delivery. Las devoluciones corresponden al mes seleccionado.':''}</p>}
    </>}
  </section>
}
