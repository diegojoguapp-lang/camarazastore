import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { salesTrend } from '../../lib/resellerStatistics'
import { formatGs } from '../../lib/utils'

const number = new Intl.NumberFormat('es-PY')
function Amount({value}) {
  return <>{number.format(value)} <small>Gs.</small></>
}

export function ProfitBreakdown({data}) {
  const adjustment = data.net - (data.gross - data.cost - data.shipping - data.earned)
  const lines = [
    ['Ventas brutas', data.gross], ['Envío cobrado', -data.shipping],
    ['Costo de productos', -data.cost], ['Comisiones generadas', -data.earned],
    ...(Math.abs(adjustment) >= 0.01 ? [['Diferencia registrada en ventas', adjustment]] : []),
    ['Neto Camaraza', data.net]
  ]
  return <div className="rv-math">
    <div>
      <h3>Ganancia neta por ventas</h3>
      <p>Es la ganancia de los pedidos antes de gastos generales. El envío se cobra aparte del precio de los productos.</p>
    </div>
    <dl>{lines.map(([label,amount])=><div key={label}>
      <dt>{label}</dt><dd className={label==='Neto Camaraza' && amount<0 ? 'rv-negative' : ''}>{formatGs(amount || 0)}</dd>
    </div>)}</dl>
  </div>
}

function SalesChart({points}) {
  const [hover, setHover] = useState(null)
  const end = points.length - 1
  const peak = Math.max(...points.map(p=>p.total), 1)
  const x = i => end ? 100*i/end : 50
  const y = i => 92 - 83*points[i].total/peak
  let line = 'M' + x(0) + ' ' + y(0)
  for (let i=1; i<=end; i++) {
    const step = (x(i) - x(i-1)) * 0.34
    line += ' C' + (x(i-1)+step) + ' ' + y(i-1) + ' ' + (x(i)-step) + ' ' + y(i) + ' ' + x(i) + ' ' + y(i)
  }
  const index = hover ?? end
  const axis = end>1 ? [0, Math.floor(end/2),end] : end ? [0,end] : [0]
  const label = points[index].label + ' · ' + formatGs(points[index].total)
  return <div className="rv-plot">
    <div className="rv-curve">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="rv-fade" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#8fe3b6" stopOpacity=".32"/><stop offset="1" stopColor="#8fe3b6" stopOpacity=".01"/>
        </linearGradient></defs>
        {[10,51,92].map(v=><path key={v} stroke="#ffffff33" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" d={'M0 '+v+'H100'}/>)}
        {end>0 && <>
          <path d={line+' L100 100 L0 100 Z'} fill="url(#rv-fade)"/>
          <path d={line} stroke="#a4e6bf" strokeWidth="2.2" vectorEffect="non-scaling-stroke" fill="none"/>
        </>}
      </svg>
      <span className="rv-point" style={{left:x(index)+'%', top:y(index)+'%'}}/>
      {hover!==null && <output className="rv-tip">{label}</output>}
      {end>0 && <input type="range" aria-label="Consultar evolución de ventas" aria-valuetext={label}
        min="0" max={end} value={index} onChange={e=>setHover(e.target.valueAsNumber)}
        onFocus={()=>setHover(index)} onBlur={()=>setHover(null)} onPointerLeave={()=>setHover(null)}
        onPointerMove={e=>{
          if (e.pointerType==='touch' || e.buttons) return
          const r=e.currentTarget.getBoundingClientRect()
          setHover(Math.min(end,Math.max(0,Math.round((e.clientX-r.left)/r.width*end))))
        }}/>}
    </div>
    <div className="rv-axis">{axis.map(i=><span key={i}>{points[i].label}</span>)}</div>
  </div>
}

export function ResellerOverview({report, period, totals}) {
  const [show, setShow] = useState(false)
  const {orders, units, accounts, inactive, withSales, gross, net, earned} = totals
  return <section className="rv-summary" aria-label="Estadísticas de reventa">
    <div className="rv-money">
      <div className="rv-gross">
        <div className="rv-kicker">Ventas brutas</div>
        <div className="rv-value"><Amount value={gross}/></div>
        {orders>0 ? <SalesChart points={salesTrend(report,period)}/> :
          <p className="rv-no-sales">Sin pedidos entregados y cobrados en este período.</p>}
      </div>
      <div className="rv-split">
        <div>
          <div className="rv-kicker">Ganancia neta de Camaraza</div>
          <div className="rv-line">
            <div className={'rv-amt '+(net<0?'rv-negative':'rv-green')}><Amount value={net}/></div>
            <button type="button" className="rv-action" aria-controls="rv-formula" aria-expanded={show} onClick={()=>setShow(!show)}>
              {show?'Ocultar cálculo':'Ver cálculo'} <ChevronDown size={15}/>
            </button>
          </div>
          <span className="rv-caption">Por ventas, antes de gastos generales</span>
        </div>
        <div>
          <div className="rv-kicker">Ganancia de revendedores</div>
          <div className="rv-amt"><Amount value={earned}/></div>
        </div>
      </div>
    </div>
    <div id="rv-formula" hidden={!show}><ProfitBreakdown data={totals}/></div>
    <dl className="rv-metrics">
      <div><dt>Total de revendedores</dt><dd><b>{accounts}</b>
        <small>{inactive ? (accounts-inactive)+(accounts-inactive===1?' activo':' activos')+' · '+inactive+(inactive===1?' inactivo':' inactivos') : 'Cuentas aprobadas'}</small></dd></div>
      <div><dt>Con al menos 1 venta</dt><dd><b>{withSales}</b>
        <small className="rv-rate">{accounts ? Math.round(100*withSales/accounts)+' % del total' : 'Sin cuentas'}</small></dd></div>
      <div><dt>Unidades vendidas</dt><dd><b>{number.format(units)}</b><small>{number.format(orders)} {orders===1?'pedido':'pedidos'}</small></dd></div>
    </dl>
  </section>
}
