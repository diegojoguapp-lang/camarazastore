import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowDownLeft, ArrowUp, ArrowUpRight, ChevronDown, Package, Search } from 'lucide-react'
import { matchesWords } from '../../lib/recordSearch'
import { cancellationLabel } from '../../lib/businessOperations'
import { formatDatePy } from '../../lib/dateUtils'
import { sum } from '../../lib/reportModel'
import { count, gs, pct, gain, stamp } from './reportFormat'

const products = [['name','Producto'],['units','Unidades'],['revenue','Facturación'],['profit','Ganancia']]
const columns = {
  sales:[...products,['stock','Stock'],['units_30','Últ. 30 días']],
  profit:[...products,['margin','Margen'],['fee','Comisiones']],
  cash:[['name','Concepto'],['time','Fecha'],['source','Origen'],['destination','Destino'],['signed','Importe']]
}

function SearchBox({value,onChange,label}) {
  return <label className="cr-search"><Search className="cr-icon"/>
    <input type="search" placeholder={label} aria-label={label} autoComplete="off" value={value} onChange={e=>onChange(e.target.value)}/>
  </label>
}

function Thumbnail({row,cash}) {
  const [broken,setBroken] = useState(false)
  const Icon = !cash ? Package : row.signed < 0 ? ArrowUpRight : ArrowDownLeft
  return <span className="cr-thumb">
    {!broken && row.image ? <img alt="" loading="lazy" src={row.image} onError={()=>setBroken(true)}/> : <Icon className="cr-icon"/>}
  </span>
}

function ResultRow({row:r,tab,open,onToggle}) {
  const cash = tab==='cash'
  const details = cash ? [
    ['Fecha y hora',formatDatePy(r.time,{dateStyle:'short',timeStyle:'medium'})],['Tipo',r.type],['Operador',r.operator],
    ['Pedido',r.saleId ? <Link to={'/admin/ventas/'+r.saleId}>{r.order}</Link> : r.order],
    ['Referencia',r.reference],['Saldo tras el movimiento',r.balance!=null && gs(r.balance)]
  ] : [
    ['Unidades entregadas',count(r.units)],['Ganancia por unidad',Number(r.units)?gs(r.profit/r.units):'—'],
    ['Margen',pct(r.margin)],['Comisiones',gs(r.fee)],['Stock disponible',count(r.stock)],['Vendidas en 30 días',count(r.units_30)]
  ]
  const sub = cash ? r.type : r.model || (count(r.units) + (Number(r.units)===1?' unidad':' unidades'))
  return <>
    <tr className={open?'cr-active':''}>
      <td><button className="cr-name" data-item={r.id} aria-expanded={open} onClick={onToggle}>
        <Thumbnail row={r} cash={cash}/><span>{r.name}<small>{sub}</small></span><ChevronDown className="cr-icon"/>
      </button></td>
      {cash ? <>
        <td data-note="Fecha">{stamp(r.date)}</td>
        <td data-note="Origen">{r.source}</td><td data-note="Destino">{r.destination}</td>
        <td data-note="Importe" className={gain(r.signed)}>{r.signed>0?'+':''}{gs(r.signed)}</td>
      </> : <>
        <td data-note="Unidades">{count(r.units)}</td>
        <td data-note="Facturación">{gs(r.revenue)}</td>
        <td data-note="Ganancia" className={gain(r.profit)}>{gs(r.profit)}</td>
        {tab==='profit' ? <>
          <td data-note="Margen">{pct(r.margin)}</td><td data-note="Comisiones">{gs(r.fee)}</td>
        </> : <>
          <td data-note="Stock">{r.stock == null ? '—' : Number(r.stock)>0 ?
            <span className="cr-stock">{count(r.stock)}</span> : <span className="cr-stock cr-bad">Sin stock</span>}</td>
          <td data-note="Últ. 30 días">{count(r.units_30)}</td>
        </>}
      </>}
    </tr>
    {open && <tr className="cr-detail-tr"><td colSpan={columns[tab].length}>
      <div className="cr-detail">{details.map(([label,value])=>value && <span key={label}>{label}<b>{value}</b></span>)}</div>
    </td></tr>}
  </>
}

function sortValue(a,b,key,desc) {
  if (a[key] == null || b[key] == null) return Number(a[key]==null)-Number(b[key]==null)
  const diff = ['name','source','destination'].includes(key) ? a[key].localeCompare(b[key],'es',{numeric:true})
    : key === 'time' ? Date.parse(a.time)-Date.parse(b.time) : a[key]-b[key]
  return desc ? -diff : diff
}

export function ReportResults({tab,rows}) {
  const cash = tab==='cash'
  const cols = columns[tab]
  const title = cash ? 'Movimientos' : tab==='sales' ? 'Rendimiento por producto' : 'Rentabilidad por producto'
  const [term,setTerm] = useState('')
  const [key,setKey] = useState(cash?'time':tab==='profit'?'profit':'revenue')
  const [desc,setDesc] = useState(true)
  const [expanded,setExpanded] = useState(null)
  const [all,setAll] = useState(false)
  const filtered = useMemo(()=>rows.filter(r=>matchesWords(
    cash ? [r.name,r.type,r.source,r.destination,r.reference,r.order,r.operator,r.signed].join(' ') : [r.name,r.model].join(' '),term
  )).sort((a,b)=>sortValue(a,b,key,desc)),[rows,cash,term,key,desc])
  const visible = all ? filtered : filtered.slice(0,3)
  const Arrow = desc ? ArrowDown : ArrowUp
  function sort(k) {
    setDesc(k===key ? !desc : !['name','source','destination'].includes(k))
    setKey(k)
    setExpanded(null)
  }
  function search(value) {
    setTerm(value)
    setAll(false)
    setExpanded(null)
  }
  return <section className="cr-box cr-results">
    <div className="cr-tools"><h2>{title}</h2>
      <SearchBox label={cash?'Buscar movimiento':'Buscar producto'} value={term} onChange={search}/>
    </div>
    {filtered.length>1 && <div id="cr-compact">
      <span>Ordenar por</span><select aria-label="Ordenar por" value={key} onChange={e=>sort(e.target.value)}>
        {cols.map(([k,label])=><option key={k} value={k}>{label}</option>)}
      </select><button aria-label="Invertir orden" onClick={()=>sort(key)}><Arrow className="cr-icon"/></button>
    </div>}
    {!filtered.length ? <div className="cr-empty"><Search className="cr-icon"/>
      {term ? <>Sin resultados para esta búsqueda.<button onClick={()=>search('')}>Limpiar búsqueda</button></> : 'Sin registros para estas fechas.'}
    </div> : <>
      <table className={cash?'cr-cash-table':'cr-products'} aria-label={title}>
        <thead><tr>{cols.map(([k,label])=><th key={k} scope="col" aria-sort={key===k ? desc?'descending':'ascending' : undefined}>
          <button onClick={()=>sort(k)}>{label}{key===k && <Arrow className="cr-icon"/>}</button>
        </th>)}</tr></thead>
        <tbody>{visible.map(r=><ResultRow key={r.id} row={r} tab={tab} open={expanded===r.id}
          onToggle={()=>setExpanded(expanded===r.id ? null : r.id)}/>)}</tbody>
      </table>
      <div id="cr-footer" aria-live="polite"><span>{visible.length} de {filtered.length} {cash?'movimientos':'productos'}</span>
        {filtered.length>3 && <button onClick={()=>setAll(!all)}>{all?'Ver menos':'Ver todos'}</button>}
        <span>{cash?'Flujo':'Facturación'} · <b>{gs(sum(filtered,cash?'signed':'revenue'))}</b></span>
      </div>
    </>}
  </section>
}

export function ReportExtras({data}) {
  const [term,setTerm] = useState('')
  const resellers = data.resellers.filter(r=>matchesWords(r.name,term))
  return <>
    <details className="cr-box cr-extra">
      <summary>Revendedores del período · {data.resellers.length}<ChevronDown className="cr-icon"/></summary>
      <div className="cr-tools"><SearchBox label="Buscar revendedor" value={term} onChange={setTerm}/></div>
      {resellers.length ? <table><thead><tr>
        <th>Revendedor</th><th>Entregados</th><th>Facturación</th><th>Comisión generada</th>
      </tr></thead><tbody>{resellers.map(r=><tr key={r.id}>
        <td>{r.name}</td><td data-note="Entregados">{count(r.delivered_count)}</td>
        <td data-note="Facturación">{gs(r.revenue)}</td><td data-note="Comisión">{gs(r.commission)}</td>
      </tr>)}</tbody></table> : <p className="cr-empty">{term?'Sin resultados para esta búsqueda.':'Sin ventas de revendedores.'}</p>}
    </details>
    <details className="cr-box cr-extra">
      <summary>Motivos de cancelación · Tasa {pct(data.cancellation_rate)}<ChevronDown className="cr-icon"/></summary>
      {data.cancellation_reasons.length ? <table className="cr-cash-sum"><thead><tr><th>Motivo</th><th>Cancelados</th></tr></thead>
        <tbody>{data.cancellation_reasons.map(r=><tr key={r.reason}><td>{cancellationLabel(r.reason)}</td>
          <td data-note="Cancelados">{count(r.count)}</td></tr>)}</tbody></table> : <p className="cr-empty">Sin cancelaciones en este período.</p>}
    </details>
  </>
}
