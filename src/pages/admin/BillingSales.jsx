import { useEffect, useRef, useState } from 'react'
import {
  CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Clock3, Download, FileCheck2,
  Info, ListFilter, Percent, RotateCcw, Search, SearchX, Wallet, X
} from 'lucide-react'
import { exportRows, localMonth, statusName, summarize } from '../../lib/billing'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { matchesWords } from '../../lib/recordSearch'
import { BillingPreview, billingDate } from './BillingPreview'

export function BillingSearch({ value, change, label }) {
  return <label className="bf-search"><Search/><input type="search" aria-label={label} placeholder={label}
    value={value} onChange={e=>change(e.target.value)}/></label>
}

function download(rows,month) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([exportRows(rows)],{type:'text/csv;charset=utf-8'}))
  a.download='pruebas-camaraza-'+month+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

export function BillingPeriod({ month, change, rows }) {
  const label=formatDatePy(month+'-01',{month:'long',year:'numeric'}).replace(' de ',' ')
  function step(delta) {
    const date=new Date(month+'-15T12:00:00Z')
    date.setUTCMonth(date.getUTCMonth()+delta)
    change(date.toISOString().slice(0,7))
  }
  return <>
    <div className="bf-period">
      <button className="bf-icon" disabled={month==='0001-01'} aria-label="Mes anterior" onClick={()=>step(-1)}><ChevronLeft/></button>
      <label><CalendarDays/>{label[0].toUpperCase()+label.slice(1)}
        <input type="month" aria-label="Mes del cobro" value={month} min="0001-01" max="9999-12" required
          onClick={e=>{if(e.currentTarget.showPicker) {e.preventDefault();e.currentTarget.showPicker()}}}
          onChange={e=>{if(e.target.validity.valid && /^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) change(e.target.value)}}/>
      </label>
      <button className="bf-icon" disabled={month==='9999-12'} aria-label="Mes siguiente" onClick={()=>step(1)}><ChevronRight/></button>
    </div>
    <button className="bf-export" title="Exportar CSV" aria-label="Exportar CSV" disabled={!rows.length} onClick={()=>download(rows,month)}><Download/><span>Exportar CSV</span></button>
  </>
}

function MonthStats({ sales, status, filter }) {
  const {pending,active,amount,tax}=summarize(sales)
  const metrics=[
    ['Sin simular',pending,Clock3,'todo'],
    ['Pruebas vigentes',active,FileCheck2,'preview'],
    ['Importe simulado',formatGs(amount),Wallet],
    ['IVA incluido',formatGs(tax),Percent]
  ]
  return <section className="bf-stats bf-surface" aria-label="Totales del mes">
    {metrics.map(([label,value,Icon,key])=>{
      const Tag=key?'button':'div'
      return <Tag key={label} aria-pressed={key?status===key:undefined}
        onClick={key?()=>filter(key===status?'':key):undefined}>
        <i><Icon/></i><span>{label}<strong>{value}</strong></span>
      </Tag>
    })}
  </section>
}

const icons={todo:Clock3,preview:CircleCheck,void:X,credit:RotateCcw}
function SaleRow({ row, selected, choose }) {
  const Icon=icons[row.status]||Clock3
  return <button className="bf-sale bf-columns" aria-current={selected} data-number={row.number} onClick={choose}>
    <span className="bf-number"><b>#{row.number}</b><small>{billingDate(row.date)}</small></span>
    <span className="bf-person"><b>{row.name}</b><small>{row.channel}{row.saleStatus!=='delivered_paid'?' · Revisar venta':''}</small></span>
    <span className="bf-pill" data-status={row.status}><Icon/>{statusName[row.status]}</span>
    <strong>{formatGs(row.total)}</strong><ChevronRight className="bf-arrow"/>
  </button>
}

export function filteredSales(rows, {query,status}) {
  const term=query.trim().replace(/^#/, '')
  return rows.filter(r=>(!status||r.status===status)&&matchesWords([r.name,r.number,r.channel].join(' '),term))
}

const perPage=7
const singlePane='(max-width: 1100px)'

export function BillingSales({ sales, rows, view, change, open, month, setMonth, setup }) {
  const {query,status,selected,detail}=view
  const [narrow,resize]=useState(()=>window.matchMedia(singlePane).matches)
  const scrollTop=useRef(0)
  const found=rows.findIndex(row=>row.number===selected)
  const current=rows[Math.max(0,found)]
  const start=Math.floor(Math.max(0,found)/perPage)*perPage
  const page=rows.slice(start,start+perPage)
  // Al cambiar de estado, la venta puede salir del filtro. No abrir otra en su lugar.
  const inspecting=narrow&&detail&&found>=0
  useEffect(()=>{
    const media=window.matchMedia(singlePane)
    const onChange=()=>resize(media.matches)
    media.addEventListener('change',onChange)
    return ()=>media.removeEventListener('change',onChange)
  },[])
  function filter(patch) {
    change({...view,selected:null,detail:false,...patch})
  }
  function choose(number) {
    if(narrow) {scrollTop.current=window.scrollY;window.scrollTo(0,0)}
    change({...view,selected:number,detail:narrow})
  }
  function back() {
    change({...view,detail:false})
    requestAnimationFrame(()=>{
      document.querySelector('.bf-sale[aria-current=true]')?.focus({preventScroll:true})
      window.scrollTo(0,scrollTop.current)
    })
  }
  return <>
    {!inspecting&&<MonthStats sales={sales} status={status} filter={s=>filter({status:s,query:''})}/>}
    <div className={'bf-split'+(!current?' bf-single':'')}>
      {!inspecting&&<section className="bf-table bf-surface" aria-label="Ventas del mes">
        <div className="bf-tools">
          <h2>Ventas <span>{rows.length}</span></h2>
          <BillingSearch label="Venta, cliente o canal" value={query} change={q=>filter({query:q})}/>
          <label className="bf-state"><ListFilter/><span>{statusName[status]||'Estado'}</span><ChevronDown/>
            <select aria-label="Filtrar por estado" value={status} onChange={e=>filter({status:e.target.value})}>
              <option value="">Todos los estados</option>
              {Object.entries(statusName).map(([id,name])=><option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
        {current?<><div className="bf-head bf-columns"><span>Venta</span><span>Cliente y canal</span><span>Estado</span><span>Importe</span></div>
          <div className="bill-rows">{page.map(r=><SaleRow key={r.number} row={r} selected={r===current} choose={()=>choose(r.number)}/>)}</div>
          <div className="bf-footer bf-between">
            <span>{start+1}–{start+page.length} de {rows.length} {rows.length===1?'venta':'ventas'}</span>
            <div><button className="bf-icon" disabled={!start} aria-label="Página anterior" onClick={()=>filter({selected:rows[start-perPage].number})}><ChevronLeft/></button>
              {1+start/perPage} de {Math.ceil(rows.length/perPage)}
              <button className="bf-icon" disabled={start+perPage>=rows.length} aria-label="Página siguiente" onClick={()=>filter({selected:rows[start+perPage].number})}><ChevronRight/></button>
            </div>
          </div>
        </>:<div className="bf-empty"><SearchX/><h2>Sin ventas para esta selección</h2>
          {query||status?<button onClick={()=>filter({query:'',status:''})}>Limpiar filtros</button>:
            month!==localMonth()&&<button onClick={()=>setMonth(localMonth())}>Volver al mes actual</button>}
        </div>}
      </section>}
      {current&&(!narrow||inspecting)&&<BillingPreview key={current.number} row={current} open={open} back={back} setup={setup}/>}
    </div>
    {!inspecting&&<p className="bf-hint"><Info/>Los totales del mes excluyen las pruebas anuladas y las que tienen nota de crédito total.</p>}
  </>
}
