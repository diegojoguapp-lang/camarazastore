import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, CircleDollarSign, Landmark, ListOrdered, Target, Wallet } from 'lucide-react'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { shareOf } from '../../lib/financeCharts'
import './financeVisuals.css'

const number = new Intl.NumberFormat('es-PY')
const percent = new Intl.NumberFormat('es-PY',{style:'percent',maximumFractionDigits:1})
const shortDate = day => formatDatePy(day,{day:'numeric',month:'short'})
export function FinanceTabs({ current }) {
  return <nav className="fin-tabs" aria-label="Vistas de finanzas">
    {[[Wallet,'Cuentas','/admin/finanzas'],[ListOrdered,'Movimientos','/admin/finanzas?vista=movimientos'],[Target,'Meta mensual','/admin/meta-mensual']].map(([Icon,name,url]) =>
      <Link key={name} to={url} aria-current={current === name ? 'page' : undefined}><Icon size={15} aria-hidden="true"/>{name}</Link>)}
  </nav>
}

export function Amount({ value }) {
  return value == null ? <strong className="fin-figure fin-unavailable">Sin estimación</strong> :
    <strong className="fin-figure">{number.format(value)} <small>Gs.</small></strong>
}

export function GoalStage({ name, value, goal }) {
  const fraction = shareOf(value,goal)
  return <div className="fin-stage"><div><span>{name}</span><b>{goal > 0 ? percent.format(fraction) : 'Sin compromisos'}</b></div>
    <progress aria-label={name} max="1" value={fraction}/>
    <small>{formatGs(value)} de {formatGs(goal)}</small>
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

export function AccountsOverview({ accounts, dashboard, total }) {
  const cash = accounts.filter(a=>a.account_type==='cash').reduce((n,a)=>n+Number(a.current_balance),0)
  const bank = accounts.filter(a=>a.account_type==='bank').reduce((n,a)=>n+Number(a.current_balance),0)
  const groups = [['Efectivo',cash],['Bancos',bank]]
  if (accounts.some(a=>!['cash','bank'].includes(a.account_type))) groups.push(['Otras cuentas',total-cash-bank])
  const max = Math.max(1,...groups.map(([,v])=>Math.abs(v)))
  return <div className="fin-spread"><section className="fin-cover">
    <div className="fin-caption"><Wallet size={18}/> Saldo en cuentas activas</div><Amount value={total}/>
    <div className="fin-cover-foot"><div><span>Ingresos del mes</span><b>{dashboard.month_income == null ? 'Sin datos' : formatGs(dashboard.month_income)}</b></div>
      <div><span>Egresos del mes</span><b>{dashboard.month_expense == null ? 'Sin datos' : formatGs(dashboard.month_expense)}</b></div></div>
  </section><section className="fin-paper fin-distribution"><header className="fin-chart-head"><h2>Dónde está el dinero</h2><span>{accounts.length} {accounts.length===1?'cuenta activa':'cuentas activas'}</span></header>
    {groups.map(([label,value])=><div key={label} className="fin-balance-row"><div><span>{label}</span><b>{formatGs(value)}</b></div>
      <div className="fin-track" aria-hidden="true"><i className={value<0?'negative':label==='Bancos'?'bank':''} style={{width:Math.abs(value)/max*100+'%'}}/></div></div>)}
    <div className="fin-net"><CircleDollarSign size={16}/> Ganancia neta del mes <b>{dashboard.month_net_profit == null ? 'Sin datos' : formatGs(dashboard.month_net_profit)}</b></div>
  </section></div>
}

export function AccountIdentity({ account }) {
  const Icon = account.account_type==='cash' ? Wallet : Landmark
  return <div className="fin-account-id"><i><Icon size={18}/></i><div><strong>{account.name}</strong><small>{account.account_type==='cash'?'Efectivo':account.bank_name || 'Banco'}</small></div>
    <span>{account.is_active?'Activa':'Archivada'}</span></div>
}

export function FlowChart({ flow }) {
  const [selected,setSelected] = useState(null)
  const { income,expense,bins } = flow
  const peak = Math.max(1,...bins.flatMap(b=>[b.income,b.expense]))
  const bin = bins.find(b=>b.from===selected)
  const dateRange = b => b.from===b.to ? shortDate(b.from) : shortDate(b.from)+' – '+shortDate(b.to)
  return <div className="fin-spread"><section className="fin-cover"><div className="fin-caption"><ListOrdered size={18}/> Flujo neto de la selección</div>
    <Amount value={income-expense}/><div className="fin-cover-foot"><div><span><ArrowDownLeft size={14}/> Entradas</span><b>{formatGs(income)}</b></div>
    <div><span><ArrowUpRight size={14}/> Salidas</span><b>{formatGs(expense)}</b></div></div></section>
    <section className="fin-paper fin-flow"><header className="fin-chart-head"><h2>Entradas y salidas</h2><div className="fin-legend"><span>Entradas</span><span>Salidas</span></div></header>
    {bins.length ? <>
      <div className="fin-bars" role="group" aria-label="Flujo por período">{bins.map(b=><button key={b.from} aria-label={dateRange(b)+', entradas '+formatGs(b.income)+', salidas '+formatGs(b.expense)}
        aria-pressed={selected===b.from} onClick={()=>setSelected(b.from)} onFocus={()=>setSelected(b.from)} onMouseEnter={()=>setSelected(b.from)}>
        <i style={{height:b.income/peak*84+'%'}}/><i style={{height:b.expense/peak*84+'%'}}/></button>)}</div>
      <div className="fin-axis"><span>{shortDate(bins[0].from)}</span><span>{shortDate(bins.at(-1).to)}</span></div>
      <div className="fin-flow-detail">{bin ? dateRange(bin)+' · Entradas '+formatGs(bin.income)+' · Salidas '+formatGs(bin.expense) : 'Flujo externo, sin saldos iniciales ni transferencias internas.'}</div>
    </> : <p className="fin-empty">Sin entradas ni salidas externas para esta selección.</p>}</section></div>
}
