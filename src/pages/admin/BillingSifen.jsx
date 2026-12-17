import { useState } from 'react'
import { Check, ChevronRight, CircleCheck, Download, FileCheck2, LockKeyhole, Minus } from 'lucide-react'
import { billing, RatePicker } from '../../components/Billing'
import { supabase } from '../../lib/supabase'
import { departments, issuerIssues, profileIssues, pyTime, saleIssues } from '../../lib/sifen'
import { buildTestInvoice } from '../../lib/sifenXml'
import { sifenExample } from '../../lib/sifenExample'
import { formatGs } from '../../lib/utils'

async function request(payload={}) {
  const {data,error}=await supabase.rpc('admin_sifen_test',{payload})
  if(error||!data) throw Error(error?.code==='P0001'?error.message:'No se pudo revisar e-Kuatia. Volvé a intentarlo.')
  return data
}

export async function loadSifen() {
  const [settings,products]=await Promise.all([request(),billing('rates')])
  return {...settings,count:products.length,missing:products.filter(p=>p.rate==null).length}
}

function download(name,text,type) {
  const url=URL.createObjectURL(new Blob([text],{type}))
  const link=document.createElement('a')
  link.href=url
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}

function CheckRow({done,title,description,go}) {
  const Icon=done?CircleCheck:Minus
  return <button type="button" className="sf-row" onClick={go}>
    <Icon className={done?'sf-ok':''}/><span><b>{title}</b><small>{description}</small></span><ChevronRight/>
  </button>
}

function Draft({doc,profile,options,example=false}) {
  const [preview,set]=useState(null)
  const [error,fail]=useState('')
  function generate() {
    try {
      // Disposable preview. No fiscal sequence, certificate or CSC on the browser.
      const security=2+crypto.getRandomValues(new Uint32Array(1))[0]%999999998
      set(buildTestInvoice(doc,profile,options,{serial:1,security}))
      fail('')
    } catch(e){fail(e.message)}
  }
  return <div className="sf-draft">
    {preview?<><small>CDC de ejemplo · Número simulado 0000001</small>
      <code>{preview.cdc.match(/.{4}/g).join(' ')}</code>
      <p>Sin firma ni valor fiscal. {example?'Solo contiene datos ficticios.':'Contiene datos del cliente y del local. Guardalo de forma privada.'}</p>
      <button type="button" onClick={()=>download('BORRADOR-'+(example?'ejemplo':doc.number)+'.xml',preview.xml,'application/xml')}><Download/>Descargar borrador XML</button>
    </>:<button type="button" onClick={generate}><FileCheck2/>{example?'Probar XML con un ejemplo':'Preparar borrador XML'}</button>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

const empty={phone:'',house:'',department:'',cityCode:'',city:'',activityCode:'',activity:'',start:''}
export function BillingSifen({initial,go}) {
  const [saved,set]=useState(initial)
  const [fields,edit]=useState({...empty,...initial.profile})
  const [busy,lock]=useState(false)
  const [note,say]=useState('')
  const [error,fail]=useState('')
  const {issuer,profile,revision}=saved
  const missing=issuerIssues(issuer), pending=profileIssues(profile)
  const pendingLocation=profileIssues(profile,true).length>0
  function change(field,value) {edit({...fields,[field]:value});say('');fail('')}
  function input(key,label,max,placeholder,numeric=false) {
    return <label>{label}<input value={fields[key]} required maxLength={max} placeholder={placeholder}
      inputMode={numeric?'numeric':'text'} onChange={e=>change(key,e.target.value)}/></label>
  }
  async function save(e) {
    e.preventDefault()
    const next=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.trim()]))
    next.activityCode=next.activityCode.toUpperCase()
    const issues=profileIssues(next,true)
    if(issues.length){fail('Revisá estos datos del local. '+issues.join(' · '));return}
    lock(true);fail('');say('')
    try {
      const result=await request({profile:next,revision})
      set(result);edit(result.profile);say('Datos guardados para las pruebas.')
    } catch(e){fail(e.message)} finally {lock(false)}
  }
  return <div className="sf-layout">
    <section className="bf-surface">
      <div className="bf-description"><h2>Preparar e-Kuatia</h2>
        <p>Revisá los datos de Camaraza antes de probar la conexión con la DNIT.</p></div>
      <CheckRow title="Emisor" done={!missing.length} go={()=>go('settings')} description={missing.length?missing.join(' · '):issuer.name+' · '+issuer.document}/>
      <CheckRow title="IVA por producto" done={!!initial.count&&!initial.missing} go={()=>go('rates')}
        description={initial.missing?initial.missing+' sin tasa de un total de '+initial.count:initial.count===1?'1 producto con tasa definida':initial.count+' productos con tasa definida'}/>
      <CheckRow title="Local y actividad" done={!pendingLocation} go={()=>document.getElementById('sf-local').focus()}
        description={pendingLocation?'Completá la ficha del local.':profile.city+' · '+profile.activityCode}/>
      <div className="sf-block">
        <h3><LockKeyhole/>Emisión desactivada</h3>
        <p>{!profile.start?'Falta la fecha de habilitación de prueba. ':''}La firma y la conexión se verifican en el servidor. Nunca ingreses claves, certificados ni el CSC en esta pantalla.</p>
        <a href="https://www.dnit.gov.py/web/e-kuatia/guias" target="_blank" rel="noreferrer">Ver guías de la DNIT ↗</a>
      </div>
      <div className="sf-block"><h3>Prueba sin conexión</h3><p>Podés generar un ejemplo acá o abrir una venta cobrada en Comprobantes y tocar «Revisar para e-Kuatia».</p>
        <Draft {...sifenExample()} example/>
        {!pending.length&&!missing.length&&<details>
          <summary>Configuración para el servidor de pruebas</summary>
          <p>Incluye datos del emisor guardados y del local. Conservá este archivo en privado.</p>
          <button type="button" onClick={()=>download('perfil.json',JSON.stringify({environment:'TEST',issuer,profile},null,2),'application/json')}><Download/>Descargar perfil</button>
        </details>}
      </div>
    </section>
    <form className="bf-surface bill-settings" onSubmit={save}>
      <fieldset disabled={busy}>
        <div><h2 id="sf-local" tabIndex="-1">Datos del local</h2>
          <p>Usá los datos de tu constancia de RUC. Podés guardar sin la fecha de habilitación.</p></div>
        <div className="sf-pair">{input('phone','Teléfono',15,'Solo números',true)}{input('house','N.º de casa',6,'0 si no tiene',true)}</div>
        <label>Departamento<select value={fields.department} required onChange={e=>change('department',e.target.value)}>
          {departments.map((d,i)=><option key={i} value={i||''}>{d||'Elegí el departamento'}</option>)}
        </select></label>
        <div className="sf-pair">{input('cityCode','Código de ciudad',5,'Según DNIT',true)}{input('city','Nombre de ciudad',60,'Según DNIT')}</div>
        {input('activityCode','Código de actividad económica',8,'Según RUC')}
        {input('activity','Descripción de la actividad',300,'Tal como aparece en el RUC')}
        <label>Inicio del timbrado de prueba (opcional)<input type="date" max={pyTime().slice(0,10)} value={fields.start} onChange={e=>change('start',e.target.value)}/></label>
        <small>Usá la fecha de habilitación que recibiste en Marandu para el ambiente de prueba.</small>
        <button className="bf-primary"><Check/>{busy?'Guardando…':'Guardar datos del local'}</button>
        {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
      </fieldset>
    </form>
  </div>
}

export function SaleReview({number,setup}) {
  const [record,set]=useState(null)
  const [busy,lock]=useState(false)
  const [error,fail]=useState('')
  const [options,edit]=useState({})
  async function review() {
    if(record) {set(null);edit({});return}
    lock(true);fail('')
    try {set(await request({number}))} catch(e){fail(e.message)} finally {lock(false)}
  }
  const original=record?.sale
  const doc=original&&{...original,items:original.items.map((line,i)=>
    line.rate!=null?line:{...line,rate:options.rates?.[i]??null})}
  const issues=doc?saleIssues(doc,options):[]
  const incomplete=doc&&(issuerIssues(doc.issuer).length+profileIssues(record.profile).length>0)
  return <div className="sf-review">
    <button type="button" disabled={busy} aria-expanded={!!doc} onClick={review}>
      <FileCheck2/>{busy?'Revisando…':doc?'Cerrar revisión':'Revisar para e-Kuatia'}</button>
    {error&&<p role="alert">{error}</p>}
    {doc&&<section>
      <h3>Revisión local · Venta #{number}</h3>
      <p>Solo se prepara un borrador. El cobro y las existencias se mantienen.</p>
      {doc.method==='mixed'&&doc.transfer>0&&<p>Efectivo {formatGs(doc.total-doc.transfer)} · Transferencia {formatGs(doc.transfer)}</p>}
      {incomplete&&<button type="button" onClick={setup}>Completar datos de e-Kuatia<ChevronRight/></button>}
      <label>¿Cómo se hizo la venta?<select value={options.presence||''} onChange={e=>edit({...options,presence:Number(e.target.value)})}>
        <option value="">Elegí una opción</option><option value="1">Presencial</option><option value="2">Electrónica</option><option value="4">A domicilio</option>
      </select></label>
      {doc.buyer?.type==='ruc'&&<label>Titular del RUC<select value={options.taxpayer||''} onChange={e=>edit({...options,taxpayer:Number(e.target.value)})}>
        <option value="">Elegí una opción</option><option value="1">Persona física</option><option value="2">Persona jurídica</option>
      </select></label>}
      {doc.channel==='Reventa'&&<label className="bill-check"><input type="checkbox" checked={!!options.confirmBuyer}
        onChange={e=>edit({...options,confirmBuyer:e.target.checked})}/>Verifiqué el comprador y el importe total de la reventa.</label>}
      {original.items.some(line=>line.rate==null)&&<div className="sf-rates">
        <b>IVA pendiente</b>
        <p>Estas tasas se usan solo en este borrador. El catálogo queda igual.</p>
        {original.items.map((line,i)=>line.rate==null&&<label key={line.item}>
          {line.name} · {formatGs(line.amount)}
          <RatePicker label={'IVA de '+line.name} value={doc.items[i].rate}
            change={rate=>edit({...options,rates:{...options.rates,[i]:rate}})}/>
        </label>)}
      </div>}
      {issues.length>0&&<ul>{issues.map(issue=><li key={issue}>{issue}</li>)}</ul>}
      {!incomplete&&!issues.length&&<Draft key={JSON.stringify(options)} doc={doc} profile={record.profile} options={options}/>}
    </section>}
  </div>
}
