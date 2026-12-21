import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { businessDate, operationRange, orderCode, shiftDate, customerWhatsApp } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { matchesWords } from '../../lib/recordSearch'
import { getCommissionWeek, getSundayCommissionWarnings, payCommissionWeek } from '../../lib/adminCommissionsApi'
import { getFinancialAccounts } from '../../lib/adminFinanceApi'
import { CommissionCalendar } from './CommissionCalendar'
import './weeklyCommissions.css'

const dayTitle = date => formatDatePy(date, { weekday:'long', day:'2-digit', month:'2-digit', year:'numeric' })
const fullDate = date => date.split('-').reverse().join('/')
const saleCount = n => n === 1 ? '1 venta' : n + ' ventas'
function isMonday(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false
  const d = new Date(value + 'T12:00Z')
  return d.getUTCDay() === 1 && d.toISOString().slice(0,10) === value
}
function Initials({name}) {
  const parts = name.trim().split(/\s+/)
  return <span className="wc-avatar" aria-hidden="true">{parts[0]?.[0]}{parts.length>1 && parts.at(-1)[0]}</span>
}
function WeekCaption({data, current}) {
  return <p className="wc-caption"><strong>{data.start===current?'Comisión de esta semana':'Comisión de la semana'}</strong>{' · Del '}{dayTitle(data.start)} al {dayTitle(data.end)}</p>
}
function PersonCard({person, href}) {
  const payable = person.due>0
  return <article className="wc-person"><div className="wc-identity"><Initials name={person.name}/><div><h3>{person.name}</h3><small>{person.code} · {saleCount(person.orders)}</small></div></div>
    <strong className="wc-amount">{payable?formatGs(person.due):person.has_prepared || person.free_gross>0?'Compensado por ajustes':person.paid>0?'Pagado':person.orders?'Sin comisión':'Sin ventas'}</strong>
    {(payable || person.orders>0 || person.has_prepared) && <Link className={payable?'wc-pay':'wc-secondary'} aria-label={(payable?'Pagar comisiones de ':'Ver detalle de ')+person.name} to={href}>{payable?'Pagar comisiones':'Ver detalle'}</Link>}
  </article>
}
function PaymentPanel({data, person, refresh, onPaid}) {
  const [open,setOpen]=useState(false)
  const [accounts,setAccounts]=useState(null)
  const [account,setAccount]=useState('')
  const [method,setMethod]=useState('transferencia')
  const [reference,setReference]=useState('')
  const [error,setError]=useState('')
  const [loadingError,setLoadingError]=useState(false)
  const [retry,setRetry]=useState(0)
  const [busy,setBusy]=useState(false)
  const submitting=useRef(false)
  const live=useRef(true)
  const formRef=useRef(null)
  const startRef=useRef(null)
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  useEffect(()=>{
    if(!open)return
    let active=true
    formRef.current?.focus()
    setAccounts(null);setLoadingError(false)
    getFinancialAccounts().then(rows=>{if(active)setAccounts(rows.filter(row=>row.is_active))})
      .catch(()=>{if(active)setLoadingError(true)})
    return ()=>{active=false}
  },[open,retry])
  const amount = data.prepared_id ? person.prepared : person.free_gross-person.deduction
  const actionable = person.free_gross>0 || person.has_prepared
  const bank=data.recipient?.some(Boolean) ? data.recipient : null
  const phone=customerWhatsApp(data.phone)
  const aliasLink=phone && phone+'?text='+encodeURIComponent('Hola '+person.name+', ¿me pasás tu alias y el nombre del titular para transferirte las comisiones del '+fullDate(data.start)+' al '+fullDate(data.end)+'?')
  const tooEarly=businessDate()<data.payment_day
  async function submit(event) {
    event.preventDefault()
    if(submitting.current || !account || tooEarly)return
    submitting.current=true;setBusy(true);setError('')
    try {
      await payCommissionWeek({week:data.start,reseller:person.id,review:data.review,amount,account,method,reference})
    } catch(reason) {
      if(live.current){setError(reason.message || 'No se pudo confirmar. Actualizá el detalle para comprobar el estado.');setBusy(false)}
      submitting.current=false
      return
    }
    if(live.current)onPaid((amount>0?'Pago registrado: '+formatGs(amount):'Compensación registrada')+' · '+person.name+'.')
  }
  if(!actionable) return <p className="wc-box">{person.paid>0?'La comisión de esta semana ya está pagada.':'Esta semana no tiene saldo pendiente.'}</p>
  return <section className="wc-box wc-transfer"><h2>Pago a {person.name}</h2>
    {amount>0 && (!open || method==='transferencia') && <>
      {bank ? <p><strong>{bank[0]}</strong>{bank[1] && ' · '+bank[1]}<br/>{bank[2]}{bank[3] && ' · '+bank[3]}</p> :
        <p>Podés registrar el pago sin cargar la cuenta del revendedor. Si transferís, verificá el alias y el titular antes de pagar.</p>}
      {aliasLink && <div><a className="wc-secondary" href={aliasLink} target="_blank" rel="noreferrer">Pedir alias por WhatsApp</a></div>}
    </>}
    {data.prepared_id && <p>Liquidación preparada · {formatGs(amount)}.{person.free_gross>0 && ' Las ventas restantes se liquidan después de este pago.'}</p>}
    {data.cancelled ? <p>Este lote está cancelado.</p> : tooEarly ? <p>Podés confirmar el pago desde el {dayTitle(data.payment_day)}.</p> : !open ?
      <button type="button" className="wc-pay" ref={startRef} onClick={()=>setOpen(true)}>{amount>0?'Registrar pago de '+formatGs(amount):'Revisar compensación'}</button> :
      <form onSubmit={submit} className="wc-payment-form">
        <h3 tabIndex={-1} ref={formRef}>Confirmar {amount>0?'pago':'compensación'} · {formatGs(amount)}</h3>
        <p>{amount>0?'Registrá el pago una vez que hayas entregado o transferido el dinero.':'Los ajustes cubren toda la comisión. Confirmá para cerrar estas ventas con un importe de cero guaraníes.'}</p>
        {loadingError ? <p role="alert">No se pudieron cargar las cuentas. <button type="button" onClick={()=>setRetry(n=>n+1)}>Reintentar</button></p> :
          accounts?.length===0 && <p role="alert">No hay cuentas de salida activas.</p>}
        <div className="wc-fields"><label>Cuenta de salida<select required value={account} disabled={busy || !accounts?.length} onChange={e=>setAccount(e.target.value)}><option value="">{!accounts && !loadingError?'Cargando cuentas…':'Elegí la cuenta'}</option>{accounts?.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Forma de pago<select value={method} disabled={busy} onChange={e=>setMethod(e.target.value)}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option></select></label>
        <label>Comprobante (opcional)<input value={reference} maxLength={120} disabled={busy} onChange={e=>setReference(e.target.value)}/></label></div>
        {error && <p role="alert" className="wc-error">{error} <button type="button" className="wc-secondary" onClick={refresh}>Actualizar detalle</button></p>}
        <div className="wc-actions"><button type="submit" className="wc-pay" disabled={busy || !account || !accounts?.length || !!error}>{busy?'Registrando…':amount>0?'Confirmar pago':'Confirmar compensación'}</button>
        <button type="button" disabled={busy} className="wc-secondary" onClick={()=>{setOpen(false);setError('');requestAnimationFrame(()=>startRef.current?.focus())}}>Cancelar</button></div>
      </form>}
  </section>
}
function WeeklyDetail({data,current,back,onPaid,refresh}) {
  const person=data.people[0]
  const heading=useRef(null)
  useEffect(()=>{heading.current?.focus({preventScroll:true})},[person?.id])
  if(!person)return <><Link to={back}>Volver a comisiones</Link><p>No se encontró el revendedor.</p></>
  const days=new Map()
  for(const line of data.lines){
    const day=businessDate(line.delivered_at)
    if(!days.has(day))days.set(day,[])
    days.get(day).push(line)
  }
  const phone=customerWhatsApp(data.phone)
  const summaryMessage=phone && phone+'?text='+encodeURIComponent('Hola '+person.name+'. Resumen de comisiones del '+fullDate(data.start)+' al '+fullDate(data.end)+'. Total vendido: '+formatGs(person.sold)+'. Comisión ganada: '+formatGs(person.earned)+'. Pendiente de pago: '+formatGs(person.due)+'.')
  return <>
    <Link className="wc-back" to={back}><ArrowLeft size={16}/> Volver a comisiones</Link>
    <div className="wc-identity"><Initials name={person.name}/><div><h1 tabIndex={-1} ref={heading}>{person.name}</h1><p>{person.code} · {saleCount(person.orders)}</p></div></div>
    <WeekCaption data={data} current={current}/>
    <dl className="wc-metrics">{[['Total vendido',person.sold],['Comisión ganada',person.earned],...(person.applied_changes?[['Ajustes aplicados',person.applied_changes]]:[]),...(person.paid?[['Ya pagado',person.paid]]:[]),...(person.deduction?[['Ajuste por descontar',-person.deduction]]:[]),['Pendiente de pago',person.due]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{formatGs(v)}</dd></div>)}</dl>
    <section className="wc-sales"><h2>Ventas por día</h2>
    {!days.size && <p>Sin ventas entregadas y cobradas en esta semana.</p>}
    {[...days].map(([day,lines])=><div key={day} className="wc-day"><h3>{dayTitle(day)}</h3><table aria-label={'Ventas del '+dayTitle(day)}>
      <thead><tr><th>Producto</th><th>Cant.</th><th>Vendido</th><th>Comisión</th></tr></thead><tbody>{lines.map(line=><tr key={line.item_id || line.sale_id}><td><strong>{line.product}</strong><small>{orderCode(line)}{line.state==='paid'?' · Pagado':line.state==='pending'?' · En liquidación':''}</small></td><td>{line.qty}</td><td>{formatGs(line.sold)}</td><td><b>{formatGs(line.earned)}</b>{line.qty>1 && <small>{formatGs(line.earned/line.qty)} c/u</small>}</td></tr>)}</tbody></table></div>)}</section>
    <PaymentPanel data={data} person={person} refresh={refresh} onPaid={onPaid}/>
    {summaryMessage && <a className="wc-back" href={summaryMessage} target="_blank" rel="noreferrer">Compartir resumen por WhatsApp</a>}
  </>
}
export function CommissionsAdmin() {
  const [params,setParams]=useSearchParams()
  const current=operationRange('this_week').from
  const week=isMonday(params.get('semana'))?params.get('semana'):current
  const selected=params.get('detalle') || ''
  const [search,setSearch]=useState(()=>params.get('revendedor') || '')
  const [revision,setRevision]=useState(0)
  const [result,setResult]=useState(null)
  const [notice,setNotice]=useState('')
  const [warnings,setWarnings]=useState([])
  const key=week+'|'+selected+'|'+revision
  const data=result?.key===key?result.data:null
  const error=result?.key===key?result.error:''
  function refresh(){setRevision(n=>n+1)}
  useEffect(()=>{
    let active=true
    getCommissionWeek(week,selected).then(data=>{if(active)setResult({key,data})}).catch(e=>{if(active)setResult({key,error:e.message})})
    return ()=>{active=false}
  },[week,selected,key])
  useEffect(()=>{
    let active=true
    getSundayCommissionWarnings().then(rows=>{if(active)setWarnings(rows)}).catch(()=>{if(active)setWarnings(null)})
    return ()=>{active=false}
  },[revision])
  function weekParams(w,id){
    const next=new URLSearchParams()
    next.set('semana',w)
    if(id)next.set('detalle',id)
    if(search.trim())next.set('revendedor',search.trim())
    return next
  }
  const back='/admin/comisiones?'+weekParams(week)
  const changeWeek=w=>{setNotice('');setParams(weekParams(w))}
  const rows=data?.people || []
  const pending=rows.filter(r=>r.due>0)
  const match=r=>matchesWords(r.name+' '+(r.code || ''),search)
  const others=rows.filter(r=>!r.due && match(r))
  const cards=list=>list.map(p=><PersonCard key={p.id} person={p} href={'/admin/comisiones?'+weekParams(week,p.id)}/>)
  return <div className="admin-page cam-workspace weekly-commissions">
    {!selected && <header className="wc-heading"><div><h1>Comisiones</h1>{data && <WeekCaption data={data} current={current}/>}</div>
      <div className="wc-actions"><button aria-label="Semana anterior" className="wc-secondary" onClick={()=>changeWeek(shiftDate(week,-7))}><ChevronLeft size={16}/> Anterior</button>
      <button className="wc-secondary" disabled={week===current} onClick={()=>changeWeek(current)}>Esta semana</button>
      <button aria-label="Semana siguiente" className="wc-secondary" disabled={week>=current} onClick={()=>changeWeek(shiftDate(week,7))}><ChevronRight size={16}/></button></div></header>}
    {error ? <p role="alert" className="wc-error">{error} <button className="wc-secondary" onClick={refresh}>Reintentar</button> {selected && <Link to={back}>Volver a comisiones</Link>}</p> : !data ? <p role="status">Cargando comisiones…</p> : selected ?
      <WeeklyDetail key={key} data={data} current={current} back={back} refresh={refresh} onPaid={text=>{setNotice(text);refresh();setParams(weekParams(week),{replace:true})}}/> :
      <>
        <section className="wc-banner"><div><span>Pendiente de pago</span><strong>{formatGs(pending.reduce((sum,r)=>sum+r.due,0))}</strong></div><div><span>Fecha de pago</span><b>{dayTitle(data.payment_day)}</b><small>Si el lunes es feriado, se paga el martes.</small></div></section>
        {notice && <p role="status" className="wc-notice">{notice}</p>}
        <div className="wc-heading"><div><h2>Revendedores por pagar</h2><small>{pending.length} con saldo · De mayor a menor</small></div><label className="wc-search"><Search size={16}/><input type="search" aria-label="Buscar revendedor" placeholder="Buscar revendedor" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
        <div className="wc-stack">{cards(pending.filter(match))}{!pending.some(match) && <p>{search?'Ningún revendedor con saldo coincide con la búsqueda.':'No hay comisiones pendientes de pago en esta semana.'}</p>}</div>
        {others.length>0 && <details className="wc-other" key={search?'search':'all'} open={search?true:undefined}><summary>Sin saldo pendiente ({others.length})</summary><div className="wc-stack">{cards(others)}</div></details>}
      </>}
    {!selected && <footer className="wc-footer"><nav aria-label="Liquidaciones"><Link to="/admin/comisiones/pagos">Liquidaciones</Link><Link to="/admin/comisiones/pagos?estado=paid">Historial de pagos</Link></nav><CommissionCalendar onSaved={refresh}/>
      {warnings===null?<p role="alert">No se pudo verificar si hay domingos históricos pendientes. <button onClick={refresh}>Reintentar</button></p> : warnings.length>0 && <details><summary>Domingos anteriores al 07/12/2026 pendientes de revisión ({warnings.length})</summary>{warnings.map(w=><p key={w.sale_id}><Link to={'/admin/ventas/'+w.sale_id}>{w.reseller_name} · {w.product_name}</Link> · {formatGs(w.reseller_commission)}</p>)}</details>}</footer>}
  </div>
}
