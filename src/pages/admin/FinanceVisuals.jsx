import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ArrowRightLeft, Target, Wallet } from 'lucide-react'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import './financeVisuals.css'
import './financeDesk.css'

const number = new Intl.NumberFormat('es-PY')
export const num = n => n == null ? '—' : number.format(Math.round(n))
export const pct = n => n == null ? '—' : (n*100).toLocaleString('es-PY',{maximumFractionDigits:1})+' %'
export const gs = n => n == null ? '—' : formatGs(Math.round(n))
export const shortDate = day => formatDatePy(day,{day:'numeric',month:'short'})
export const pctCss = n => Math.min(100,Math.max(0,n*100))+'%'
const tabs = [[Wallet,'Cuentas','/admin/finanzas'],[ArrowRightLeft,'Movimientos','/admin/finanzas?vista=movimientos'],[Target,'Meta mensual','/admin/meta-mensual']]
export function FinanceHeader({title,today,children,tools}) {
  return <>
    <div className="topnav"><nav aria-label="Finanzas" className="fin-tabs">{tabs.map(([Icon,name,url])=>
      <Link key={name} to={url} aria-current={title===name?'page':undefined}><Icon/>{name}</Link>)}</nav>{tools}</div>
    <div className="heading"><div><h1>{title}</h1><span className="date"><CalendarDays/>{formatDatePy(today,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span></div>
      <div className="actions">{children}</div>
    </div>
  </>
}

export function Money({value,hidden=false}) {
  if (value == null && !hidden) return <span className="bigvalue unavailable">Sin estimación</span>
  return <span className="bigvalue">{hidden?'••••••••':num(value)} <small>Gs.</small></span>
}
export function Toggle({title,items,value,onChange}) {
  return <div className="switches" role="group" aria-label={title}>{items.map(([key,name])=>
    <button type="button" key={key} aria-pressed={value===key} onClick={()=>onChange(key)}>{name}</button>)}</div>
}
export function Metric({label,value,detail,kind,Icon}) {
  return <div className="stat"><span>{Icon && <Icon size={15}/>}{label}</span><b className={kind}>{value}</b>{detail&&<small>{detail}</small>}</div>
}

export function LineChart({values,dates,small=false,color='var(--green)',stroke=3}) {
  const id=useId().replaceAll(':','')
  const [picked,setPicked]=useState(null)
  const low=Math.min(...values),high=Math.max(...values)
  const points=values.map((n,i)=>[values.length===1?300:i*600/(values.length-1),high===low?65:116-100*(n-low)/(high-low)])
  const path=points.map(([x,y],i)=>{
    if(!i)return 'M'+x+' '+y
    const [px,py]=points[i-1]
    return ' C'+(px+(x-px)*.34)+' '+py+','+(x-(x-px)*.34)+' '+y+','+x+' '+y
  }).join('')
  const active=Math.min(picked??points.length-1,points.length-1)
  const [x,y]=points[active]
  return <div className={small?'mini-line':'curve'} style={{'--tint':color}}>
    <svg viewBox="0 0 600 130" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient x1="0" x2="0" y1="0" y2="1" id={'fill'+id}><stop stopColor={color} stopOpacity={small ? .19 : .24}/><stop offset="1" stopColor={color} stopOpacity=".015"/></linearGradient></defs>
      {!small && [18,68,118].map(y=><line key={y} x1="0" x2="600" y1={y} y2={y} stroke="var(--line)" vectorEffect="non-scaling-stroke"/>)}
      <path d={path+' L600 130 H0Z'} fill={'url(#fill'+id+')'}/>
      <path d={path} fill="none" stroke={color} strokeWidth={small?1.6:stroke} strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
      {!small && <line x1={x} x2={x} y1={y} y2="130" stroke={color} strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>}
    </svg>
    {!small && <><span className="curve-dot" style={{left:x/6+'%',top:y/1.3+'%'}}/>
      {picked!==null && <span className="chart-tip" style={{left:'clamp(78px,'+x/6+'%,100% - 78px)'}}>{shortDate(dates[active])} · {gs(values[active])}</span>}
      <input type="range" min="0" max={values.length-1} aria-label="Saldo por día" value={active}
        aria-valuetext={shortDate(dates[active])+', '+gs(values[active])}
        onChange={e=>setPicked(Number(e.target.value))} onBlur={()=>setPicked(null)}
        onPointerMove={e=>{const rect=e.currentTarget.getBoundingClientRect();setPicked(Math.max(0,Math.min(values.length-1,Math.round((e.clientX-rect.left)*(values.length-1)/rect.width))))}}
        onPointerLeave={()=>setPicked(null)}/>
      <div className="x-axis">{dates.map((d,i)=>(i===0 || i===dates.length-1 || i%Math.ceil(dates.length/7)===0 && i<dates.length-2) &&
        <span key={d}>{i===dates.length-1?'Hoy':i===0?shortDate(d):Number(d.slice(-2))}</span>)}</div>
    </>}
  </div>
}

export function SalesTrend({ trend, data }) {
  const [series,setSeries] = useState('profit')
  const [picked,setPicked] = useState(null)
  const id=useId()
  const points = trend?.points || []
  const last = points.length - 1
  const active = picked === null ? last : Math.min(picked,last)
  const point = points[active]
  const total = series === 'profit' ? data.contribution : data.revenue
  const monthLength = Number(trend?.last.slice(-2)) || 31
  const high = Math.max(0,...points.map(p=>p[series]))
  const low = Math.min(0,...points.map(p=>p[series]))
  const x = i => 3 + 94 * i / (monthLength - 1)
  const y = n => 80 - 69 * (n-low) / (high-low || 1)
  let path = 'M3 ' + y(0)
  for (const [i,p] of points.entries()) path += ' H' + x(i) + ' V' + y(p[series])
  const canPlot = !!point && Number(data.orders)>0
  return <section className="fin-trend fin-paper"><header className="fin-chart-head"><h2>Evolución del mes</h2>
    <div className="fin-switch" aria-label="Indicador del gráfico">{[['profit','Ganancia'],['sales','Ventas']].map(([key,label])=>
      <button key={key} type="button" aria-pressed={series===key} onClick={()=>setSeries(key)}>{label}</button>)}</div></header>
    <div className="fin-trend-number"><b>{formatGs(point ? point[series] : total)}</b><span>{point ? 'Acumulado al ' + shortDate(point.day) : 'Acumulado del mes'}</span></div>
    {canPlot ? <div className="fin-plot">
      <svg viewBox="0 0 100 90" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#89b49e" stopOpacity=".36"/><stop offset="100%" stopColor="#89b49e" stopOpacity=".08"/></linearGradient></defs>
        {[11,45,80].map(h=><path key={h} d={'M3 '+h+' H97'} className="fin-gridline"/>)}
        <path d={path+' V'+y(0)+' H3 Z'} fill={'url(#'+id+')'}/>
        <path d={path} className="fin-line"/>
        <path d={'M'+x(active)+' 8 V82'} className="fin-guide"/>
      </svg>
      <i className="fin-dot" style={{left:x(active)+'%',top:y(point[series])/90*100+'%'}}/>
      <input aria-label="Día del acumulado" type="range" min="0" max={last} value={active} aria-valuetext={shortDate(point.day)+', '+formatGs(point[series])}
        style={{left:x(0)+'%',width:(x(last)-x(0))+'%'}} onChange={e=>setPicked(Number(e.target.value))}/>
      </div> : <p className="fin-empty">{!trend ? 'El historial diario no está disponible.' : 'Sin ventas entregadas en este período.'}</p>}
    {canPlot && <div className="fin-axis"><span>1 {formatDatePy(point.day,{month:'short'})}</span><span>15</span><span>{monthLength}</span></div>}
  </section>
}
