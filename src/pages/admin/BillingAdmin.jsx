import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, FileCheck2, FilePlus2, FlaskConical, Percent, ReceiptText, Store } from 'lucide-react'
import { BillingSifen, loadSifen } from './BillingSifen'
import { BillingDialog, Identity, RatePicker, billing } from '../../components/Billing'
import { localMonth, rateName } from '../../lib/billing'
import { matchesWords } from '../../lib/recordSearch'
import { supabase } from '../../lib/supabase'
import { BillingPeriod, BillingSales, BillingSearch, filteredSales } from './BillingSales'
import { ProductPhoto } from './BillingPreview'
import './billingDesk.css'
import './billingSifen.css'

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
  return <div className="bf-issuer">
  <form className="bill-settings bf-surface" onSubmit={save}>
    <fieldset disabled={busy}>
      <div><h2>Datos del emisor</h2><p>Se usarán en los próximos comprobantes de prueba.</p></div>
      <Identity value={form} change={change} issuer/>
      <label>Dirección del local<input required minLength={4} maxLength={200} value={form.address||''} onChange={e=>change({...form,address:e.target.value})}/></label>
      <div className="bill-actions">{[['branch','Establecimiento'],['point','Punto de expedición']].map(([key,label])=>
        <label key={key}>{label}<input inputMode="numeric" required maxLength={3} pattern="[0-9]{3}" placeholder="Ej. 001" value={form[key]||''} onChange={e=>change({...form,[key]:e.target.value})}/></label>)}</div>
      <small>Usá los códigos declarados para el local. Nunca ingreses contraseñas, certificados ni el código de seguridad del contribuyente acá.</small>
      {note && <p role="status">{note}</p>}{error && <p role="alert">{error}</p>}
      <button className="bf-primary"><Check/>Guardar emisor de prueba</button>
    </fieldset>
  </form>
  <section className="bf-surface">
    <h2>Encabezado del comprobante</h2>
    <div className="bf-well"><article className="bf-receipt">
      <strong className="bf-brand">Camaraza<span>.</span></strong>
      <h3>{form.name||'Emisor pendiente de configurar'}</h3>
      <p>RUC {form.document||'pendiente'}</p><p>{form.address}</p>
      <p>Establecimiento {form.branch||'–'} · Punto {form.point||'–'}</p>
    </article></div>
  </section>
  </div>
}

const batchSize=40

function RateRows({ products, ids, mark }) {
  const [photos,setPhotos]=useState({})
  const keys=products.map(p=>p.id).join(',')
  useEffect(()=>{
    if (!keys) return
    const request=new AbortController()
    async function load() {
      const {data}=await supabase.from('products').select('id,main_image_url')
        .in('id',keys.split(',')).abortSignal(request.signal)
      if (data&&!request.signal.aborted) setPhotos(Object.fromEntries(data.map(p=>[p.id,p.main_image_url])))
    }
    const timer=setTimeout(()=>load().catch(()=>{}),160)
    return ()=>{clearTimeout(timer);request.abort()}
  },[keys])
  return products.map(p=><label className="bf-rate" key={p.id}>
    <input type="checkbox" checked={ids.includes(p.id)} onChange={e=>mark(e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/>
    <ProductPhoto url={photos[p.id]}/>
    <span>{p.name}<small>{p.model}</small></span><b className={p.rate==null?'bf-warning':''}>{rateName(p.rate)}</b>
  </label>)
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
  const [limit,show]=useState(batchSize)
  const checked=visible.length>0 && visible.length===ids.length
  function mark(next) {select(next);say('');fail('')}
  async function assign() {
    if (!ids.length || busy) return
    if (!window.confirm('¿Asignar «'+rateName(rate)+'» a '+ids.length+' producto(s)? Se aplicará solo a nuevas pruebas.')) return
    lock(true);fail('')
    try {
      const result=await billing('assign',{ids,rate:rate??'unset'})
      set(rows.map(r=>ids.includes(r.id)?{...r,rate}:r))
      select([]);show(batchSize);say('Productos actualizados · '+result.count)
    } catch(e){fail(e.message)} finally {lock(false)}
  }
  return <section className="bf-catalog bf-surface">
    <div className="bf-description">
      <h2>IVA por producto</h2>
      <p>Los precios ya incluyen IVA. Confirmá las tasas con tu contador. Los cambios mantienen los precios y las pruebas guardadas.</p>
    </div>
    <fieldset className="bf-tools" disabled={busy}>
      {focus?<button onClick={reset}>Ver todos los productos</button>:<>
        <BillingSearch label="Producto o modelo" value={query} change={v=>{search(v);mark([]);show(batchSize)}}/>
        <label className="bill-check"><input type="checkbox" checked={pending} onChange={e=>{filter(e.target.checked);mark([]);show(batchSize)}}/>Sin tasa ({rows.filter(r=>r.rate==null).length})</label>
      </>}
      <RatePicker label="Tasa de la selección" value={rate} change={change}/>
      <button className="bf-primary" onClick={assign} disabled={!ids.length||ids.length>500}>Aplicar a {ids.length}</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}{note && <p role="status">{note}</p>}
    {visible.length>500 && <p>Filtrá para seleccionar hasta 500 productos a la vez.</p>}
    {visible.length ? <fieldset className="bill-rates" disabled={busy}>
      <label className="bill-check"><input type="checkbox" disabled={visible.length>500} checked={checked} onChange={()=>mark(checked?[]:visible.map(p=>p.id))}/>Seleccionar todos los resultados ({visible.length})</label>
      {Array.from({length:Math.ceil(Math.min(limit,visible.length)/batchSize)},(_,i)=>
        <RateRows key={i} products={visible.slice(i*batchSize,(i+1)*batchSize)} ids={ids} mark={mark}/>)}
      {visible.length>limit&&<button className="bf-more" onClick={()=>show(limit+batchSize)}>Ver más productos</button>}
    </fieldset>:<p className="bf-empty">No hay productos para esta selección.</p>}
  </section>
}

const tabs=[['list','Comprobantes',ReceiptText],['rates','IVA por producto',Percent],['settings','Emisor',Store],['sifen','e-Kuatia',FileCheck2]]
const initialView={query:'',status:'',selected:null,detail:false}

export function BillingAdmin() {
  const [params,route]=useSearchParams()
  const focus=params.get('producto')
  const [tab,switchTo]=useState(focus?'rates':params.get('vista')==='sifen'?'sifen':'list')
  const [month,period]=useState(localMonth)
  const [view,change]=useState(initialView)
  const [number,open]=useState(null)
  const [revision,refresh]=useState(0)
  const [data,set]=useState(null)
  const [error,fail]=useState('')
  const key=[tab,month,revision].join('/')
  const update=()=>refresh(x=>x+1)
  useEffect(()=>{
    let active=true
    const source=tab==='sifen'?loadSifen():billing(tab,tab==='list'?{month}:{})
    source.then(result=>{if(active)set({result,key})})
      .catch(e=>{if(active)fail(e.message)})
    return ()=>{active=false}
  },[key,month,tab])
  const ready=data?.key===key
  const sales=ready&&tab==='list'?data.result:[]
  const rows=filteredSales(sales,view)
  function setMonth(value) {period(value);change(initialView);fail('')}
  function showTab(id) {
    fail('');switchTo(id);change({...view,detail:false})
    if(focus||params.has('vista')||id==='sifen')route(id==='sifen'?{vista:'sifen'}:{},{replace:true})
  }
  return <section className="cam-workspace bill-admin">
    <div className="bill-heading">
      <div className="bf-intro">
        <div><h1>Facturación</h1><span><FlaskConical/>Modo de prueba</span></div>
        <p>Sin validez fiscal ni envío al SIFEN.</p>
      </div>
      <div className="bf-actions">
        {tab==='list'&&<BillingPeriod month={month} change={setMonth} rows={rows}/>}
        <button className="bf-primary bf-example" onClick={()=>open(0)}><FilePlus2/>Probar ejemplo</button>
      </div>
    </div>
    <nav className="bill-tabs" aria-label="Facturación">
      {tabs.map(([id,label,Icon])=><button key={id} aria-pressed={tab===id} onClick={()=>showTab(id)}><Icon/>{label}</button>)}
    </nav>
    {error?<p role="alert">{error} <button onClick={()=>{fail('');update()}}>Reintentar</button></p>:
      !ready?<p role="status">Cargando…</p>:tab==='settings'?<Issuer initial={data.result}/>:tab==='rates'?
      <ProductRates initial={data.result} focus={focus} reset={()=>route({})} key={focus||'all'}/>:
      tab==='sifen'?<BillingSifen initial={data.result} go={showTab}/>:
      <BillingSales sales={sales} rows={rows} view={view} change={change} open={open} month={month} setMonth={setMonth} setup={()=>showTab('sifen')}/>}
    {number!==null && <BillingDialog number={number} close={()=>open(null)} changed={update}/>}
  </section>
}
