import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronRight, Download, FileText, Search } from 'lucide-react'
import { BillingDialog, Identity, RatePicker, billing } from '../../components/Billing'
import { localMonth, exportRows, rateName, statusName, summarize } from '../../lib/billing'
import { formatGs } from '../../lib/utils'
import { formatDateTimePy } from '../../lib/dateUtils'
import { matchesWords } from '../../lib/recordSearch'

function Issuer({initial}) {
  const [form,edit]=useState(initial)
  const [busy,lock]=useState(false)
  const [note,say]=useState('')
  const [error,fail]=useState('')
  const change=v=>{edit(v);say('');fail('')}
  async function save(e) {
    e.preventDefault()
    lock(true);fail('');say('')
    try {edit(await billing('configure',{...form,type:'ruc'}));say('Emisor guardado para nuevas pruebas.')}
    catch(e) {fail(e.message)} finally {lock(false)}
  }
  return <form className="bill-settings" onSubmit={save}>
    <fieldset disabled={busy}>
      <h2>Datos del emisor</h2>
      <Identity value={form} change={change} issuer/>
      <label>Dirección del local<input required minLength={4} maxLength={200} value={form.address||''} onChange={e=>change({...form,address:e.target.value})}/></label>
      <div className="bill-actions">{[['branch','Establecimiento'],['point','Punto de expedición']].map(([key,label])=>
        <label key={key}>{label}<input inputMode="numeric" required maxLength={3} pattern="[0-9]{3}" placeholder="Ej. 001" value={form[key]||''} onChange={e=>change({...form,[key]:e.target.value})}/></label>)}</div>
      <small>Usá los códigos declarados para el local. Nunca ingreses contraseñas, certificados ni el código de seguridad del contribuyente acá.</small>
      {note && <p role="status">{note}</p>}{error && <p role="alert">{error}</p>}
      <button className="bill-main">Guardar emisor</button>
    </fieldset>
  </form>
}

function Finder({value,change,label}) {
  return <label className="bill-search"><Search size={18}/><input type="search" aria-label={label} placeholder={label} value={value} onChange={e=>change(e.target.value)}/></label>
}

function ProductRates({initial,focus,reset}) {
  const [rows,set]=useState(initial)
  const [query,search]=useState('')
  const [pending,filter]=useState(false)
  const [ids,select]=useState([])
  const [rate,change]=useState(null)
  const [busy,lock]=useState(false)
  const [note,say]=useState('')
  const [error,fail]=useState('')
  const visible=rows.filter(r=>(!focus||r.id===focus)&&(!pending||r.rate==null)&&matchesWords(r.name+' '+(r.model||''),query))
  const checked=visible.length>0 && visible.length===ids.length
  function mark(next) {select(next);say('');fail('')}
  async function assign() {
    if (!ids.length || busy) return
    if (!window.confirm('¿Asignar «'+rateName(rate)+'» a '+ids.length+' producto(s)? Se aplicará solo a nuevas pruebas.')) return
    lock(true);fail('')
    try {
      const result=await billing('assign',{ids,rate:rate??'unset'})
      set(rows.map(r=>ids.includes(r.id)?{...r,rate}:r))
      select([]);say('Productos actualizados · '+result.count)
    } catch(e){fail(e.message)} finally {lock(false)}
  }
  return <>
    <p>Los precios ya incluyen IVA. Confirmá las tasas con tu contador. Esta selección no modifica precios ni pruebas guardadas.</p>
    <fieldset className="bill-filter" disabled={busy}>
      {focus?<button onClick={reset}>Ver todos los productos</button>:<>
        <Finder label="Producto o modelo" value={query} change={v=>{search(v);mark([])}}/>
        <label className="bill-check"><input type="checkbox" checked={pending} onChange={e=>{filter(e.target.checked);mark([])}}/>Sin tasa · {rows.filter(r=>r.rate==null).length}</label>
      </>}
      <RatePicker label="Tasa de la selección" value={rate} change={change}/>
      <button className="bill-main" onClick={assign} disabled={!ids.length||ids.length>500}>Aplicar a {ids.length}</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}{note && <p role="status">{note}</p>}
    {visible.length>500 && <small>Filtrá para seleccionar hasta 500 productos a la vez.</small>}
    {visible.length ? <fieldset className="bill-rates" disabled={busy}>
      <label className="bill-check"><input type="checkbox" disabled={visible.length>500} checked={checked} onChange={()=>mark(checked?[]:visible.map(p=>p.id))}/>Seleccionar visibles · {visible.length}</label>
      {visible.map(p=><label className="bill-check" key={p.id}>
        <input type="checkbox" checked={ids.includes(p.id)} onChange={e=>mark(e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/>
        <span>{p.name}<small>{p.model}</small></span><b>{rateName(p.rate)}</b></label>)}
    </fieldset>:<p>No hay productos para esta selección.</p>}
  </>
}

function download(rows,month) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([exportRows(rows)],{type:'text/csv;charset=utf-8'}))
  a.download='pruebas-camaraza-'+month+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

export function BillingAdmin() {
  const [params,route]=useSearchParams()
  const focus=params.get('producto')
  const [tab,switchTo]=useState(focus?'rates':'list')
  const [month,period]=useState(localMonth)
  const [query,search]=useState('')
  const [status,filter]=useState('')
  const [number,open]=useState(null)
  const [revision,refresh]=useState(0)
  const [data,set]=useState(null)
  const [error,fail]=useState('')
  const key=[tab,month,revision].join('/')
  const update=()=>refresh(x=>x+1)
  useEffect(()=>{
    let active=true
    billing(tab,tab==='list'?{month}:{}).then(result=>{if(active)set({result,key})})
      .catch(e=>{if(active)fail(e.message)})
    return ()=>{active=false}
  },[key,month,tab])
  const ready=data?.key===key
  const rows=(ready && tab==='list'?data.result:[]).filter(r=>(!status||r.status===status)&&matchesWords([r.name,r.number,r.channel].join(' '),query))
  const stats=summarize(rows)
  return <main className="admin-page ax-page cam-workspace bill bill-admin">
    <div className="bill-heading">
      <div><h1>Facturación</h1><p>Simulaciones · Sin validez fiscal ni envío al SIFEN</p></div>
      <button className="bill-main" onClick={()=>open(0)}><FileText size={18}/>Probar con un ejemplo</button>
    </div>
    <nav className="bill-tabs" aria-label="Facturación">
      {Object.entries({list:'Comprobantes',rates:'IVA por producto',settings:'Emisor'}).map(([id,name])=>
        <button key={id} aria-pressed={tab===id} onClick={()=>{fail('');switchTo(id);if(focus)route({})}}>{name}</button>)}
    </nav>
    {error?<p role="alert">{error} <button onClick={()=>{fail('');update()}}>Reintentar</button></p>:
      !ready?<p role="status">Cargando…</p>:tab==='settings'?<Issuer initial={data.result}/>:tab==='rates'?
      <ProductRates initial={data.result} focus={focus} reset={()=>route({})} key={focus||'all'}/>:<>
        <div className="bill-filter">
          <label>Mes del cobro<input type="month" value={month} onChange={e=>{if(e.target.value)period(e.target.value)}}/></label>
          <Finder label="Venta, cliente o canal" value={query} change={search}/>
          <label>Estado<select value={status} onChange={e=>filter(e.target.value)}><option value="">Todos</option>
            {Object.entries(statusName).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          <button disabled={!rows.length} onClick={()=>download(rows,month)}><Download size={17}/>Exportar CSV</button>
        </div>
        <div className="bill-stats">
          <div>Sin simular<strong>{stats.pending}</strong></div>
          <div>Pruebas vigentes<strong>{stats.active}</strong></div>
          <div>Importe simulado<strong>{formatGs(stats.amount)}</strong></div>
          <div>IVA incluido<strong>{formatGs(stats.tax)}</strong></div>
        </div>
        <small>Ventas del período seleccionado. Los importes excluyen las pruebas anuladas y con crédito total.</small>
        {rows.length?<div className="bill-rows">
          {rows.map(r=><button key={r.number} onClick={()=>open(r.number)}>
            <span><b>#{r.number}</b><small>{formatDateTimePy(r.date)}</small></span>
            <span><b>{r.name}</b><small>{r.channel}{r.saleStatus!=='delivered_paid'?' · Revisar venta':''}</small></span>
            <span data-status={r.status}>{statusName[r.status]}</span>
            <b>{formatGs(r.total)}</b><ChevronRight size={18}/>
          </button>)}
        </div>:<p className="bill-empty">No hay ventas para esta selección.</p>}
      </>}
    {number!==null && <BillingDialog number={number} close={()=>open(null)} changed={update}/>}
  </main>
}
