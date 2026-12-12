import {useState} from 'react'
import {ArrowRight, Box, ChartNoAxesCombined, Check, Flag, ShoppingBag} from 'lucide-react'
import {Money, Metric, Toggle, num, pct, gs, shortDate, pctCss} from './FinanceVisuals'
import {datesBetween, isSellingDay, addDays, ratio} from '../../lib/salesPace'
import {operationRange} from '../../lib/operationDates'
import {salesTarget} from '../../lib/financeDesk'
import {dailyUnitGoal} from '../../lib/dailyUnits'
import {DailyUnitGoal} from './DailyUnitGoal'

export function GoalCard({data,month,schedule,model,onSheet}) {
  const {plan,goal,close,costs}=model
  const progress=Math.max(0,plan.free/goal)
  const [scope,setScope]=useState('day')
  const {amount,days,orders,units,end}=salesTarget(data,month,schedule,model,scope)
  const length=Number(operationRange('month',month+'-01').to.slice(-2))
  const current=data.today.slice(0,7)
  const elapsed=month===current?Number(data.today.slice(-2)):month<current?length:0
  const calendar=pct(elapsed/length)
  const caption=plan.gap===0?'Meta cubierta.':month<current?'El período ya cerró.':!plan.days?'Sin días de venta restantes.':
    plan.margin==null?'Sin ventas de referencia para estimar el margen.':plan.margin<=0?'Se necesita un margen positivo para proyectar ventas.':
    scope==='week'?'Hasta el '+shortDate(end)+' · '+days+' días de venta':
    days+' días de venta restantes'+(month===current && isSellingDay(data.today,schedule)?', incluido hoy':'')
  return <div className="pair goals">
    <section className="paper forest goalhero">
      <div className="between"><div className="minor"><Flag/> Ganancia libre del mes</div><span className="goal-day ins-calendar" title={calendar+' del mes'}><i style={{'--elapsed':pctCss(elapsed/length)}} aria-hidden="true"/>{month===current?'Día '+elapsed+' de '+length:month<current?'Mes cerrado':'Mes futuro'}</span></div>
      <Money value={plan.free}/><div className="goal-target">{plan.free<0?'Faltan '+gs(-plan.free)+' para cubrir gastos y cuotas':'de '+gs(goal)+' después de gastos y cuotas'}</div>
      {costs>0 && plan.free<0 && <div className="cost-cover"><span>Gastos cubiertos · {pct(Math.max(0,data.contribution)/costs)} · Meta libre de {gs(goal)}</span><div className="track"><i style={{width:pctCss(data.contribution/costs)}}/></div></div>}
      <div className="progress-stats"><b>{pct(progress)}</b><span>{plan.gap?'Faltan '+gs(plan.gap):'Meta alcanzada'}</span></div>
      <div className="blocks" role="meter" aria-label={'Avance hacia '+gs(goal)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,progress*100)}>
        {Array.from({length:40},(_,i)=>i+1).map(n=><i key={n}><span style={{width:Math.max(0,Math.min(1,progress*40-n+1))*100+'%'}}/></i>)}</div>
      <div className="milestone">{[0,25,50,75,100].map(v=><span key={v} className={v<=progress*100?'achieved':''}>{v>0&&v<=progress*100&&<Check size={12}/>}{v?v+' M':'0'}</span>)}</div>
      <div className="hero-base"><span><ChartNoAxesCombined/> {month<current?'Resultado del mes':'Cierre al ritmo actual'}</span><strong>{close==null?'Sin estimación':gs(close)}</strong></div>
    </section>
    <section className="paper target-card">
      <div className="between"><div className="minor">Falta vender</div><Toggle title="Plazo de venta" items={[['day','Por día'],['week','Esta semana'],['month','Al cierre']]} value={scope} onChange={setScope}/></div>
      <Money value={amount}/>
      <div className="muted">{caption}</div>
      <div className="target-values">
        <Metric label="Pedidos" value={num(orders)} Icon={ShoppingBag}/>
        <Metric label="Uds. estimadas" value={num(units)} Icon={Box}/>
        <Metric label="Margen" value={pct(plan.margin)} Icon={ChartNoAxesCombined}/>
      </div>
      <button className="linkto" onClick={onSheet}>Ver lo vendido y lo que falta por plazo <ArrowRight/></button>
    </section>
  </div>
}

export function DayBreakdown({data,model,month,schedule}) {
  const [mode,setMode]=useState('collected')
  const [picked,setPicked]=useState(null)
  const [focus,setFocus]=useState(null)
  const {from,to}=operationRange('month',month+'-01')
  const last=data.today<to?data.today:to
  const selected=picked||last
  const rows=datesBetween(from,last).map(day=>({day,...(data.ledger?.[day]||addDays([]))}))
  const current=rows.find(row=>row.day===(focus||selected))||rows.at(-1)
  const units=mode==='units'
  const display=value=>units?num(value)+(value===1?' unidad':' unidades'):gs(value)
  const target=units?dailyUnitGoal:mode==='profit'?model.baseProfitPerDay:model.plan.margin>0?model.baseProfitPerDay/model.plan.margin:null
  const scaled=target!=null&&current&&(units||isSellingDay(current.day,schedule))
  const values=rows.map(r=>r[mode])
  const peak=Math.max(units?dailyUnitGoal:1,...values)*1.16
  const floor=Math.min(0,...values)*1.1
  const range=peak-floor
  const label=d=>d===data.today?'Hoy':shortDate(d)
  return <section className="paper byday">
    <div className="between"><h2>Ritmo de venta</h2><Toggle title="Gráfico diario" items={[['collected','Ventas'],['units','Unidades'],['profit','Ganancia']]} value={mode} onChange={setMode}/></div>
    {!data.ledger?<p className="empty">El detalle diario no está disponible. Actualizá para reintentar.</p>:!current?<p className="empty">Este mes todavía no comenzó.</p>:<>
      <div className="day-stats"><span>{label(current.day)}</span><b>{display(current[mode])}</b>{scaled&&<span className={current[mode]>=target?'plus':'minus'}>{pct(current[mode]/target)} del objetivo</span>}</div>
      <div className="dailybars" role="group" aria-label="Elegir día del mes">
        {rows.map((r,i)=><button key={r.day} aria-pressed={selected===r.day} className={r[mode]<0?'loss':r[mode]===0?'no-sales':target!=null&&r[mode]>=target?'reached':''}
          aria-label={shortDate(r.day)+', '+display(r[mode])} onClick={()=>setPicked(r.day)}
          onPointerEnter={()=>setFocus(r.day)} onPointerLeave={()=>setFocus(null)} onFocus={()=>setFocus(r.day)} onBlur={()=>setFocus(null)}>
          <i style={{height:pctCss(Math.abs(r[mode])/range),bottom:pctCss((Math.min(0,r[mode])-floor)/range)}}/>
          <small>{i===rows.length-1?label(r.day):i%Math.ceil(rows.length/10)===0 && (rows.length<=12||i<rows.length-2)?i+1:''}</small>
        </button>)}
        {floor<0&&<i className="zero-line" style={{bottom:pctCss(-floor/range)}}/>}
        {target!=null&&target<=peak&&<i className="target-line" style={{bottom:pctCss((target-floor)/range)}}/>}
      </div>
      <div className="chartlegend">{target!=null?<><span className="key"><i/>Meta alcanzada</span>
        <span className={target<=peak?'rule':''}>Objetivo base de {display(target)}{target>peak?' · fuera de escala':''}</span></>:<span>Sin margen de referencia</span>}</div>
      <DailyUnitGoal day={current.day} units={current.units}/>
      <div className="totals">
        <Metric label="Pedidos" value={num(current.orders)}/><Metric label="Uds. por pedido" value={current.orders?(current.units/current.orders).toLocaleString('es-PY',{maximumFractionDigits:1}):'—'}/>
        <Metric label="Ticket medio" value={gs(ratio(current.collected,current.orders))}/>
      </div>
      <div className="daily-net"><span>Neto tras egresos</span><b>{gs(current.profit-current.spent)}</b></div>
      <small>Ventas y ticket con delivery. La ganancia descuenta mercadería y comisiones.</small>
    </>}
  </section>
}
