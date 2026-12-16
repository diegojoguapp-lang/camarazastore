import { Fragment, useEffect, useRef, useState } from 'react'
import { progression } from '../../lib/reportModel'
import { gs, range, stamp } from './reportFormat'

const series = {
  sales:['Evolución de ventas','revenue'],
  profit:['Ganancia operativa','operating_profit'],
  cash:['Flujo neto','flow']
}

function tickLabel(n) {
  const scale = Math.abs(n) >= 1000000 ? 1000000 : Math.abs(n) >= 1000 ? 1000 : 1
  return (n / scale).toLocaleString('es-PY',{maximumFractionDigits:2}) + (scale === 1 ? '' : scale === 1000 ? ' mil' : ' M')
}

function ticksFor(values) {
  const hi = Math.max(0,...values), lo = Math.min(0,...values)
  if (hi === lo) return [0,1000,2000,3000,4000]
  const unit = 10 ** Math.floor(Math.log10((hi - lo) / 4))
  const step = [1,1.5,2,2.5,5,7.5,10,20].map(n=>Math.max(1,n*unit))
    .find(n=>Math.ceil(hi/n) - Math.floor(lo/n) <= 4)
  const start = Math.floor(lo / step)
  return Array.from({length:Math.ceil(hi/step)-start+1},(_,i)=>(i+start)*step)
}

function Plot({points, before, field, cumulative}) {
  const node = useRef(null)
  const [[w,h], setSize] = useState([500,193])
  const [focus,setFocus] = useState(null)
  useEffect(()=>{
    const observer = new ResizeObserver(([entry])=>{
      const {width,height} = entry.contentRect
      if (width > 100 && height > 60) setSize([width,height])
    })
    observer.observe(node.current)
    return ()=>observer.disconnect()
  },[])

  const current = progression(points,field,cumulative)
  const prior = before && progression(before,field,cumulative)
  const ticks = ticksFor(current.concat(prior || []))
  const last = points.length-1
  const left = Math.max(24,...ticks.map(n=>tickLabel(n).length*6.6+11)), right = w-22
  const x = i => left + (right-left)*(last ? i/last : 0.5)
  const y = n => 11+(h-37)*(ticks.at(-1)-n)/(ticks.at(-1)-ticks[0])
  const path = values => values.map((n,i)=>(i?'L':'M')+x(i)+' '+y(n)).join(' ')
  const stride = Math.max(1,Math.ceil(last*54/(right-left)))
  const labels = last ? Math.max(1,Math.floor(last/stride)) : 0
  const index = Math.min(focus ?? last,last)
  const active = [[points[index].date,current[index]]]
  if (prior) active.push([before[index].date,prior[index]])
  function hover(event) {
    const rect = event.currentTarget.getBoundingClientRect()
    setFocus(Math.max(0,Math.min(last,Math.round(last*(event.clientX-rect.left)/rect.width))))
  }
  function bar(value, offset, color) {
    return <rect x={x(0)+offset} y={Math.min(y(0),y(value))} width="38" height={Math.abs(y(0)-y(value))} rx="4" fill={color}/>
  }
  function dot(i, value, color='var(--plot1)', radius=3.5) {
    return <circle key={i} cx={x(i)} cy={y(value)} r={radius} fill={color} stroke="var(--box)" strokeWidth="1.6"/>
  }

  return <div className="cr-plot" ref={node}>
    <svg id="cr-art" width="100%" height="100%" aria-hidden="true">
      <defs><linearGradient id="cr-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="var(--plot1)" stopOpacity=".21"/>
        <stop offset="1" stopColor="var(--plot1)" stopOpacity=".015"/>
      </linearGradient></defs>
      {ticks.map(n=><Fragment key={n}>
        <line x1={left} x2={right} y1={y(n)} y2={y(n)} stroke={n?'var(--grid)':'var(--line)'} strokeDasharray={n?'3 4':undefined}/>
        <text x={left-8} y={y(n)+4} textAnchor="end">{tickLabel(n)}</text>
      </Fragment>)}
      {Array.from({length:labels+1},(_,i)=>{
        const pos = labels ? Math.round(i*last/labels) : 0
        return <text key={pos} x={x(pos)} y={h-4} textAnchor="middle">{stamp(points[pos].date)}</text>
      })}
      {last === 0 ? <>
        {prior && bar(prior[0],-43,'var(--plot2)')}
        {bar(current[0],prior?5:-19,'var(--plot1)')}
      </> : <>
        <path d={path(current)+' L'+right+' '+y(0)+' H'+left+'Z'} fill="url(#cr-fill)"/>
        {prior && <>
          <path d={path(prior)} fill="none" stroke="var(--plot2)" strokeWidth="2.2" strokeDasharray="5 6" strokeLinejoin="round"/>
          {dot(last,prior[last],'var(--plot2)',4)}
        </>}
        <path d={path(current)} fill="none" stroke="var(--plot1)" strokeWidth="2.8" strokeLinejoin="round"/>
        {current.map((n,i)=>(last < 20 || i===last) && dot(i,n))}
        {focus != null && <>
          <line x1={x(index)} x2={x(index)} y1="10" y2={h-26} stroke="var(--muted)" strokeDasharray="3 4"/>
          {prior && dot(index,prior[index],'var(--plot2)',5)}
          {dot(index,current[index],'var(--plot1)',5)}
        </>}
      </>}
    </svg>
    {focus != null && <div id="cr-tip" style={index>last/2 ? {right:w-x(index)+8} : {left:last?x(index)+8:6}}>
      {active.map(([date,value])=><span key={date}>{stamp(date)}<b>{gs(value)}</b></span>)}
    </div>}
    <input id="cr-pointer" type="range" min="0" max={last} value={index} aria-label="Consultar valores por fecha"
      aria-valuetext={active.map(([date,value])=>stamp(date)+', '+gs(value)).join(' / ')}
      style={{left,width:right-left}} onPointerMove={hover} onPointerDown={hover}
      onPointerLeave={()=>setFocus(null)} onFocus={()=>setFocus(index)} onBlur={()=>setFocus(null)}
      onChange={e=>setFocus(Number(e.target.value))}/>
  </div>
}

export function ReportTrend({tab,data,previous,detail,prior}) {
  const [cumulative,setCumulative] = useState(true)
  const [title,key] = series[tab]
  const compare = previous && prior && prior.points.length===detail?.points.length ? prior : null
  return <section className="cr-box cr-chart">
    <div className="cr-top"><h2>{title}</h2>
      <div className="cr-mode" role="group" aria-label="Agrupación">
        <button aria-pressed={!cumulative} onClick={()=>setCumulative(false)}>Por día</button>
        <button aria-pressed={cumulative} onClick={()=>setCumulative(true)}>Acumulado</button>
      </div>
    </div>
    <div className="cr-legend"><span><i/>{range(data)}</span>{compare && <span><i/>{range(previous)}</span>}</div>
    {detail ? <Plot points={detail.points} before={compare?.points} field={key} cumulative={cumulative}/>
      : <p className="cr-empty">{detail === undefined ? 'Cargando gráfico…' : 'El detalle diario no está disponible.'}</p>}
  </section>
}
