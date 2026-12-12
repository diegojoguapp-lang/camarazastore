import { useEffect, useMemo, useState } from 'react'
import { BarChart3, Flag, Layers3 } from 'lucide-react'
import { getFinanceMonth } from '../../lib/monthlyFinanceApi'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { operationRange } from '../../lib/operationDates'
import { dailyUnitGoal } from '../../lib/dailyUnits'
import { DailyUnitGoal } from './DailyUnitGoal'
import { addDays, datesBetween, isSellingDay, monthEconomics, pacePeriod, ratio, simulateClose, targetForDay } from '../../lib/salesPace'
import './salesPace.css'

const fmt = new Intl.NumberFormat('es-PY',{maximumFractionDigits:1})
const cash = n => n == null ? '—' : formatGs(Math.round(n))
const count = n => n == null ? '—' : fmt.format(Math.ceil(n))
const date = d => formatDatePy(d,{day:'numeric',month:'short'})
const periods = [['today','Hoy'],['tomorrow','Mañana'],['after','Pasado mañana'],['seven','7 días'],['thirty','30 días'],['week','Semana'],['month','Mes']]
const milestones = [25,50,75,100]

function MonthActivity({data,month,selected,onPick}) {
  const {from,to} = operationRange('month',month+'-01')
  const days = datesBetween(from,to)
  const completed = days.filter(d=>d<=data.today && data.ledger[d]?.units>=dailyUnitGoal).length
  return <div className="pace-activity"><div className="pace-linehead"><h3><Layers3 size={15}/> Unidades por día</h3>
    <span>{formatDatePy(from,{month:'long',year:'numeric'})} · {completed} {completed===1?'día con meta cumplida':'días con meta cumplida'}</span></div>
    <div className="pace-days" role="group" aria-label="Unidades entregadas por día">{days.map(d=>{
      const future=d>data.today
      const units=data.ledger[d]?.units || 0
      const label=date(d)+' · '+(future?'Pendiente':units+' de '+dailyUnitGoal+' unidades'+(units>=dailyUnitGoal?' · Meta cumplida':''))
      return <button key={d} type="button" title={label} aria-label={label} aria-pressed={selected===d} disabled={future}
        data-level={units>=dailyUnitGoal?3:units>=dailyUnitGoal/2?2:units?1:0} onClick={()=>onPick(d)}>{Number(d.slice(-2))}</button>
    })}</div>
    <div className="pace-key"><span><i/> Sin unidades</span><span><i/> 1–{dailyUnitGoal/2-1}</span><span><i/> {dailyUnitGoal/2}–{dailyUnitGoal-1}</span><span><i/> {dailyUnitGoal} o más</span><span><i/> Por venir</span></div>
  </div>
}

function MonthOutlook({model}) {
  const {plan,costs,close,breakEven,goal}=model
  const available=Math.max(0,plan.free)
  return <section className="pace-outlook"><div className="pace-linehead"><h3><Flag size={15}/> Cierre del mes</h3></div>
    <div className="pace-outlook-grid"><div><span>Ventas para cubrir el mes</span><b>{cash(breakEven)}</b><small>{cash(costs)} en gastos y compromisos</small></div>
      <div><span>Libre al ritmo actual</span><b>{cash(close)}</b><small>{plan.days===0?'Resultado al cierre':'Estimación con el ritmo de los días completos'}</small></div>
      <div className="pace-levels"><span>Hitos de ganancia libre</span><div>{milestones.map(m=><div key={m}>
        <progress aria-label={'Hito de '+m+' millones'} value={Math.max(0,Math.min(1,(available/goal*100-(m-25))/25))} max="1"/><small>{m} M</small>
      </div>)}</div></div>
    </div></section>
}

export function ClosingScenario({model}) {
  const {reference,plan,ordersPerDay,goal}=model
  const [orders,setOrders]=useState(null)
  const [ticket,setTicket]=useState(null)
  const [margin,setMargin]=useState(null)
  const orderInput=orders ?? (ordersPerDay==null?'':Math.round(ordersPerDay*10)/10)
  const ticketInput=ticket ?? (reference?.orders?Math.round(reference.collected/reference.orders):'')
  const marginInput=margin ?? (plan.margin===null?'':Math.round(plan.margin*10000)/100)
  const read=n=>n===''?null:Number(n)
  const result=simulateClose(plan,read(orderInput),read(ticketInput),marginInput===''?null:Number(marginInput)/100)
  const progress=Math.min(100,Math.max(0,(result?.projected || 0)/goal*100))
  return <div className="pace-scenario"><fieldset><legend>Supuestos para los {plan.days} días de venta restantes</legend>
    {[
      ['Pedidos adicionales por día',orderInput,setOrders,0,Math.max(100,Math.ceil(ordersPerDay||0)*2),.1],
      ['Ticket con delivery (Gs.)',ticketInput,setTicket,0,Math.max(1000000,(reference?.orders?Math.round(reference.collected/reference.orders):0)*2),1],
      ['Margen de venta (%)',marginInput,setMargin,-100,100,.01]
    ].map(([label,value,set,min,max,step])=><label key={label}>{label}
      <input type="number" min={min} max={set===setMargin?100:undefined} step={step} value={value} onChange={e=>set(e.target.value)}/>
      <input aria-label={'Ajustar '+label} type="range" min={min} max={max} step={step===1?1000:step} value={value||0} onChange={e=>set(e.target.value)}/>
    </label>)}
  </fieldset><div className="pace-sim-result" aria-live="polite">
    {result?<><b>Ganancia libre simulada <strong>{cash(result.projected)}</strong></b><div className="pace-sim-track" role="meter" aria-label="Meta simulada" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}>
      <i style={{width:progress+'%'}}/></div><span>{result.gap>0?'Faltarían '+cash(result.gap):'Alcanzarías la meta del mes.'}
      {result.needed!==null?' · Necesitarías '+count(result.needed)+' pedidos por día con ese ticket y margen.':''}</span></>:
      <span>Ingresá los tres supuestos para calcular el cierre.</span>}
  </div><small>El escenario suma solo las ventas que esperás concretar desde ahora. Podés probar valores sin modificar el plan.</small></div>
}

const actualColumns = [
  ['gross','Venta bruta',cash],['profit','Ganancia de ventas',cash],['spent','Egresos',cash],['net','Neto tras egresos',cash],
  ['orders','Pedidos',count],['units','Unidades',count]
]
const planColumns = [['sales','Venta requerida',cash],['profit','Ganancia requerida',cash],['orders','Pedidos est.',count],['units','Unidades est.',count]]

function PeriodSheet({rows,planning,totals}) {
  const [all,setAll] = useState(false)
  const columns=planning?planColumns:actualColumns
  const ordered=planning?rows:[...rows].reverse()
  const shown=all?ordered:ordered.slice(0,7)
  return <div className="pace-sheet"><div className="pace-linehead"><h3>Detalle por día</h3><span>{rows.length} {rows.length===1?'día':'días'}</span></div>
    <div className="pace-sheet-scroll" tabIndex="0" role="region" aria-label="Planilla diaria desplazable"><table>
      <thead><tr><th scope="col">Fecha</th>{columns.map(([k,label])=><th key={k} scope="col">{label}</th>)}</tr></thead>
      <tbody>{shown.map(row=><tr key={row.day}><th scope="row">{date(row.day)}</th>{columns.map(([k,,format])=><td key={k}>{format(row[k])}</td>)}</tr>)}</tbody>
      {rows.length>1 && <tfoot><tr><th scope="row">Total del período</th>{columns.map(([k,,format])=><td key={k}>{format(totals[k])}</td>)}</tr></tfoot>}
    </table></div>
    {rows.length>7 && <button className="pace-more" onClick={()=>setAll(!all)}>{all?'Ver menos días':'Ver los '+rows.length+' días'}</button>}
  </div>
}

export function SalesPace({month,data,schedule}) {
  const [mode,setMode] = useState('actual')
  const [period,setPeriod] = useState('today')
  const [picked,setPicked] = useState(null)
  const [adjacent,setAdjacent] = useState({})
  const [fetchError,setFetchError] = useState('')
  const [attempt,setAttempt] = useState(0)
  const planning=mode==='plan'
  const {from,to,anchor}=pacePeriod(month,data.today,mode,period,picked)
  const days=useMemo(()=>datesBetween(from,to),[from,to])
  const months=useMemo(()=>[...new Set(days.map(d=>d.slice(0,7)))],[days])
  const missing=months.filter(m=>m!==month && adjacent[m]?.snapshot!==data).join(',')
  useEffect(()=>{
    setFetchError('')
    if (!missing) return
    let active=true
    Promise.all(missing.split(',').map(async m=>[m,{snapshot:data,value:await getFinanceMonth(m)}]))
      .then(pairs=>{if(active)setAdjacent(prev=>({...prev,...Object.fromEntries(pairs)}))})
      .catch(()=>{if(active)setFetchError('No se pudo cargar todo el período.')})
    return ()=>{active=false}
  },[missing,attempt,data])
  const records=useMemo(()=>({...Object.fromEntries(Object.entries(adjacent).map(([m,entry])=>[m,entry.value])),[month]:data}),[adjacent,month,data])
  const models = useMemo(()=>Object.fromEntries(Object.entries(records)
    .map(([m,d])=>[m,monthEconomics(d,m,schedule)])),[records,schedule])
  const primary=models[month]
  const unavailable=months.some(m=>records[m] && records[m].ledger===null)
  const future=!planning && from>data.today
  const closed=planning && to<data.today
  const rows=[]
  if(!missing && !unavailable && !future && !closed) {
    for(const day of days) {
      const m=day.slice(0,7)
      if(planning) {
        const target=targetForDay(day,records[m],models[m],schedule,primary.reference)
        if(target) rows.push({day,...target})
      } else if(day<=data.today) {
        const actual=records[m].ledger[day] ?? addDays([])
        rows.push({day,...actual,net:actual.profit-actual.spent})
      }
    }
  }
  let totals
  let metrics=[]
  if(planning) {
    totals=Object.fromEntries(planColumns.map(([key])=>[key,rows.some(r=>r[key]===null)?null:rows.reduce((s,r)=>s+r[key],0)]))
    metrics=[['Falta vender',cash(totals.sales)],['Ganancia necesaria',cash(totals.profit)],['Pedidos estimados',count(totals.orders)],['Unidades estimadas',count(totals.units)]]
  } else {
    totals=addDays(rows)
    totals.net=totals.profit-totals.spent
    metrics=[['Vendido bruto',cash(totals.gross)],['Neto tras egresos',cash(totals.net)],['Unidades entregadas',count(totals.units)],['Pedidos cobrados',count(totals.orders)]]
  }
  function pickPeriod(key) {
    setPeriod(key)
    if(key==='tomorrow' || key==='after') setMode('plan')
  }
  const shortRange=from===to?date(from):date(from)+' – '+date(to)
  const baseProfit=planning?0:rows.reduce((sum,r)=>sum+(isSellingDay(r.day,schedule)?models[r.day.slice(0,7)].baseProfitPerDay:0),0)
  return <section className="fin-paper pace-board"><header className="pace-head"><div><div className="pace-overline"><BarChart3 size={14}/> Ventas y objetivos</div><h2>Tablero diario</h2></div>
    <div className="pace-modes" role="group" aria-label="Vista del tablero">{[['actual','Vendido'],['plan','Falta por vender']].map(([key,label])=>
      <button key={key} aria-pressed={mode===key} onClick={()=>setMode(key)}>{label}</button>)}</div></header>
    <div className="pace-periods" role="group" aria-label="Período del tablero">{periods.map(([key,label])=>{
      let text=label
      if(key==='today' && anchor!==data.today) text=date(anchor)
      if(key==='tomorrow' && anchor!==data.today) text='Día siguiente'
      if(key==='after' && anchor!==data.today) text='Dos días después'
      if(key==='week') text=planning?'Hasta fin de semana':'Semana al día'
      if(key==='month') text=planning?'Hasta fin de mes':'Mes al día'
      return <button key={key} aria-pressed={period===key} onClick={()=>pickPeriod(key)}>{text}</button>
    })}</div>
    <div className="pace-date">{planning?'Objetivo de venta':'Actividad registrada'} · {shortRange}</div>
    {fetchError?<p role="alert">{fetchError} <button onClick={()=>setAttempt(attempt+1)}>Reintentar</button></p> :
      missing?<p className="fin-empty" role="status">Consultando el período…</p> :
      unavailable?<p className="fin-empty">El detalle de ventas no está disponible. Actualizá las ventas para reintentar.</p> :
      future?<p className="fin-empty">Este período todavía no comenzó. Elegí «Falta por vender» para ver su objetivo.</p> :
      closed?<p className="fin-empty">Este período ya cerró. Elegí «Vendido» para consultar su resultado.</p> :
      <><dl className="pace-stats">{metrics.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {from===to && <DailyUnitGoal day={from} units={from>data.today?null:(records[from.slice(0,7)].ledger[from]?.units??0)} future={from>data.today}/>}
      {baseProfit>0 && <div className="pace-base"><div><b>Avance de ganancia del período</b><span>{cash(totals.profit)} de {cash(baseProfit)} · {fmt.format(Math.max(0,totals.profit)/baseProfit*100)} %</span></div>
        <progress aria-label="Avance de ganancia del período" max={baseProfit} value={Math.max(0,totals.profit)}/>
        <small>La meta base distribuye los gastos y los 100 millones entre los días de venta del mes.</small></div>}
      {!planning && <div className="pace-ratios"><span>Ticket promedio <b>{cash(ratio(totals.gross,totals.orders))}</b></span>
        <span>Ganancia por unidad <b>{cash(ratio(totals.profit,totals.units))}</b></span>
        <span>Margen de mercadería <b>{totals.gross>0?fmt.format(totals.profit/totals.gross*100)+' %':'—'}</b></span></div>}
      <p className="pace-note">{planning?'El saldo mensual se reparte entre los días de venta que quedan en cada mes. El objetivo incluye delivery. Pedidos y unidades usan el promedio observado y se redondean por período.':
        'Bruto de mercadería entregada y cobrada, sin delivery. El neto descuenta costo, comisiones y egresos registrados ese día, incluidas las cuotas pagadas.'}</p>
      </>}
    {data.ledger && <MonthActivity data={data} month={month} selected={from===to?from:null} onPick={d=>{setMode('actual');setPeriod('day');setPicked(d)}}/>}
    {rows.length>0 && <PeriodSheet key={mode+from+to} rows={rows} planning={planning} totals={totals}/>}
    <MonthOutlook model={primary}/>
  </section>
}
