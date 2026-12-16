import { useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Banknote, ChevronDown, CircleX, Package, Percent, Receipt, TrendingUp, Users, Wallet, X } from 'lucide-react'
import { change, margin, sum } from '../../lib/reportModel'
import { metricLabels } from '../../lib/reportExport'
import { count, gs, pct, gain } from './reportFormat'

const indicators = {
  sales:[['revenue',Banknote],['delivered_count',Package],['average',Receipt],['cancelled_count',CircleX]],
  profit:[['operating_profit',TrendingUp],['margin',Percent],['commissions_generated',Users],['revenue',Banknote]],
  cash:[['cash_income',ArrowDownRight],['cash_expense',ArrowUpRight],['flow',Wallet],['closing',Banknote]]
}
const format = key => key==='margin' ? pct : ['cancelled_count','delivered_count'].includes(key) ? count : gs

function Comparison({field,value,prior}) {
  const {text,up,good} = change(field,value,prior)
  const Arrow = up ? ArrowUpRight : ArrowDownRight
  return <div className="cr-lower">
    <span className={'cr-diff '+(good==null?'':good?'cr-good':'cr-bad')}>{up!=null && <Arrow className="cr-icon"/>}{text}</span>
    <span>vs. {format(field)(prior)}</span>
  </div>
}

export function ReportSummary({tab,data,previous}) {
  return <>
    <section id="cr-kpis" className="cr-box" aria-label="Resumen del período" aria-live="polite">
      {indicators[tab].map(([key,Icon])=>{
        const display = format(key)
        return <div key={key} className="cr-kpi">
          <div className="cr-kname"><Icon className="cr-icon"/>{metricLabels[key]}</div>
          <strong>{display===gs && data[key]!=null ? <>{count(data[key])} <small>Gs.</small></> : display(data[key])}</strong>
          {previous && <Comparison field={key} value={data[key]} prior={previous[key]}/>}
        </div>
      })}
    </section>
    {tab==='profit' && <div className="cr-box cr-profit">
      {['expenses','net_profit'].map(key=><div key={key}>
        {metricLabels[key]} <b className={key==='net_profit'?gain(data[key]):''}>{gs(data[key])}</b>
        {previous && <Comparison field={key} value={data[key]} prior={previous[key]}/>}
      </div>)}
    </div>}
  </>
}

const colors = ['var(--plot1)','var(--gold)','var(--violet)','#609ac2','#aa6a57','#939b51','#8a7666','#a55e90']
const choices = [['revenue','Facturación'],['operating_profit','Ganancia'],['delivered_count','Pedidos'],['commissions_generated','Comisiones']]

export function ReportShare({tab,data,cash,open,onToggle}) {
  const flow = tab==='cash'
  const [key,setKey] = useState(flow?'amount':tab==='profit'?'operating_profit':'revenue')
  const rows = flow ? cash?.spending || [] : data.channels
  const total = flow ? data.cash_expense : sum(rows,key)
  const display = format(key)
  const positive = rows.every(r=>r[key]>=0)
  const note = flow ? 'Total de egresos' : key==='operating_profit' ? (data.margin==null?'':pct(data.margin)+' de margen')
    : key==='delivered_count' ? 'Entregados' : count(data.delivered_count)+(data.delivered_count===1?' pedido':' pedidos')
  return <section className="cr-box cr-share">
    <div className="cr-top"><h2>{flow?'Egresos por categoría':'Ventas por canal'}</h2>
      {!flow && <label className="cr-pick"><select aria-label="Indicador por canal" value={key} onChange={e=>setKey(e.target.value)}>
        {choices.map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select><ChevronDown className="cr-icon"/></label>}
    </div>
    <div className="cr-share-amt"><b>{display(total)}</b><small>{note}</small></div>
    {positive && <div className="cr-stack" aria-hidden="true">
      {rows.map((r,i)=>Number(r[key])>0 && <i key={r.name} style={{'--series':colors[i],flex:Number(r[key])}}/>)}
    </div>}
    {rows.map((r,i)=><div key={r.name} className="cr-key">
      <i style={{'--series':colors[i]}}/><span>{r.name}</span>
      <b className={r[key]<0?'cr-loss':''}>{display(r[key])}</b><em>{positive ? pct(margin(r[key],total)) : '—'}</em>
    </div>)}
    {flow && !rows.length && <p className="cr-empty">{cash===undefined?'Cargando egresos…':cash?'Sin egresos en el período.':'Detalle no disponible.'}</p>}
    <button className="cr-more" aria-controls="cr-breakdown" aria-expanded={open} onClick={onToggle}>
      {open?'Ocultar desglose':flow?'Ver conciliación':'Ver desglose por canal'}<ChevronDown className="cr-icon"/>
    </button>
  </section>
}

function ChannelRow({row}) {
  return <tr><td>{row.name}</td>
    <td data-note="Pedidos">{count(row.delivered_count)}</td><td data-note="Facturación">{gs(row.revenue)}</td>
    <td data-note="Comisiones">{gs(row.commissions_generated)}</td>
    <td data-note="Ganancia" className={gain(row.operating_profit)}>{gs(row.operating_profit)}</td>
    <td data-note="Margen">{pct(row.margin)}</td>
  </tr>
}

export function ReportBreakdown({data,flow,onClose}) {
  const difference = data.closing!=null && data.opening!=null ? data.closing - data.opening - data.flow : null
  return <section id="cr-breakdown" className="cr-box">
    <div className="cr-tools"><h2>{flow?'Conciliación del período':'Resultados por canal'}</h2>
      <button aria-label="Cerrar desglose" onClick={onClose}><X className="cr-icon"/></button>
    </div>
    {flow ? <>
      <table className="cr-cash-sum">
        <thead><tr><th>Concepto</th><th>Importe</th></tr></thead>
        <tbody>
          <tr><td>Saldo inicial</td><td>{gs(data.opening)}</td></tr>
          <tr><td>Ingresos</td><td className="cr-gain">+{gs(data.cash_income)}</td></tr>
          <tr><td>Egresos</td><td className="cr-loss">{gs(-data.cash_expense)}</td></tr>
          {!!difference && <tr><td>Diferencia por conciliar</td><td>{gs(difference)}</td></tr>}
        </tbody>
        <tfoot><tr><td>Saldo final</td><td>{gs(data.closing)}</td></tr></tfoot>
      </table>
      <p className="cr-caption">Los saldos corresponden a las cuentas activas. El flujo excluye saldos iniciales y transferencias internas.</p>
    </> : <table className="cr-table-sm">
      <thead><tr>{['Canal','Pedidos','Facturación','Comisiones','Ganancia','Margen'].map(title=><th key={title}>{title}</th>)}</tr></thead>
      <tbody>{data.channels.map(r=><ChannelRow key={r.kind} row={r}/>)}</tbody>
      <tfoot><ChannelRow row={{...data,name:'Total'}}/></tfoot>
    </table>}
  </section>
}
