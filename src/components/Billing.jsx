import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Printer, Search, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { breakdown, demoInvoice, rateName } from '../lib/billing'
import { validRuc } from '../lib/sifen'
import { formatGs } from '../lib/utils'
import { formatDateTimePy } from '../lib/dateUtils'
import { paymentMethodLabel } from '../lib/salesConstants'
import '../styles/billing.css'

export async function billing(action,payload={}) {
  const {data,error}=await supabase.rpc('billing_desk',{action,payload})
  if(error || !data) throw Error(error?.code==='P0001' ? error.message : 'No se pudo consultar Facturación. Volvé a intentarlo.')
  return data
}

export function RatePicker({value,change,label,disabled=false}) {
  return <select aria-label={label} value={value??''} onChange={e=>change(e.target.value===''?null:Number(e.target.value))} disabled={disabled}>
    {[null,10,5,0].map(v=><option key={v??'none'} value={v??''}>{rateName(v)}</option>)}
  </select>
}

export function Identity({value,change,issuer=false,lookup=false}) {
  const [hint,say]=useState('')
  const type=value.type||'ruc'
  const update=(key,v)=>{say('');change({...value,type,[key]:v})}
  async function search() {
    try {
      const match=await billing('lookup',{document:value.document,type})
      if(match.name) {change(match);say('Datos de un pedido anterior. Verificalos.')}
      else say('Sin coincidencias en Camaraza.')
    } catch(e) {say(e.message)}
  }
  return <>
    <div className="bill-identity">
      {!issuer && <label>Tipo<select value={type} onChange={e=>{change({type:e.target.value,document:'',name:value.name});say('')}}>
        <option value="ruc">RUC</option><option value="ci">Cédula</option>
      </select></label>}
      <label>{type==='ruc'?'RUC con dígito verificador':'N.º de cédula'}
        <input required name="document" maxLength={12} inputMode={type==='ci'?'numeric':'text'}
          pattern={type==='ruc'?'[0-9]{5,8}-[0-9]':'[0-9]{3,12}'} placeholder={type==='ruc'?'1234567-9':'1234567'}
          value={value.document||''} onChange={e=>update('document',e.target.value.trim())}/>
      </label>
    </div>
    {type==='ruc'&&/^\d+-\d$/.test(value.document)&&!validRuc(value.document)&&<small role="alert">El dígito verificador del RUC no coincide. Revisalo antes de preparar el XML.</small>}
    {lookup && <button className="bill-link" disabled={!value.document} type="button" onClick={search}><Search size={15}/>Buscar en Camaraza</button>}
    {hint && <small role="status">{hint}</small>}
    <label>Nombre o razón social<input required minLength={2} maxLength={150} value={value.name||''} onChange={e=>update('name',e.target.value)}/></label>
    <label>Correo electrónico (opcional)<input type="email" maxLength={180} value={value.email||''} onChange={e=>update('email',e.target.value)}/></label>
  </>
}

const reference=id=>'SIM-'+String(id).slice(0,8).toUpperCase()
function Paper({doc}) {
  const {issuer,buyer,vat}=doc
  return <article className="bill-paper">
    <strong>PRUEBA · SIN VALOR FISCAL</strong>
    <h3>{doc.adjustment==='credit'?'Nota de crédito total de prueba':doc.adjustment==='void'?'Simulación anulada':'Simulación de factura'}</h3>
    <div>{issuer.name||'Emisor pendiente de configurar'}</div>
    {issuer.document && <div>RUC {issuer.document} · {issuer.branch} / {issuer.point}</div>}
    <div>{issuer.address}</div>
    <p>{reference(doc.id)} · {doc.number?'Venta '+doc.number:'Ejemplo'}<br/>{formatDateTimePy(doc.createdAt)} · {doc.channel}</p>
    <p>{buyer.name}<br/>{buyer.type==='ruc'?'RUC':'CI'} {buyer.document}</p>
    {doc.items.map(row=><div key={row.item}>{row.name}
      <div><span>{row.qty} × {formatGs(row.price)} · {rateName(row.rate)}</span><b>{formatGs(row.amount)}</b></div>
    </div>)}
    <p><span>Total {doc.adjustment==='credit'?'a acreditar':''}</span><b>{formatGs(doc.total)}</b></p>
    {doc.method && <div><span>Pago</span><span>{doc.method==='mixed'?'Efectivo + transferencia':paymentMethodLabel(doc.method)}</span></div>}
    <div><span>Exento</span><span>{formatGs(vat.exempt)}</span></div>
    <div><span>IVA 5 %</span><span>{formatGs(vat.five)}</span></div>
    <div><span>IVA 10 %</span><span>{formatGs(vat.ten)}</span></div>
    <div><span>IVA incluido</span><b>{formatGs(vat.total)}</b></div>
    {doc.adjustment && <p>{reference(doc.adjustmentId)} · {formatDateTimePy(doc.adjustedAt)}<br/>{doc.reason}</p>}
    <strong>NO ENVIADO AL SIFEN</strong>
  </article>
}

export function BillingButton({number,label='Facturación',disabled=false}) {
  const [open,show]=useState(false)
  return <>
    <button type="button" className="secondary-button bill-open" disabled={disabled} onClick={()=>show(true)}><FileText size={16}/>{label}</button>
    {open && <BillingDialog number={number} close={()=>show(false)}/>}
  </>
}

export function BillingDialog({number,close,changed}) {
  const ref=useRef(null)
  const [doc,set]=useState(null)
  const [version,refresh]=useState(0)
  const [buyer,edit]=useState({})
  const [rates,rate]=useState([])
  const [confirmed,verify]=useState(false)
  const [busy,lock]=useState(false)
  const [error,fail]=useState('')
  const [info,say]=useState('')
  const [adjust,choose]=useState('')
  const [reason,explain]=useState('')
  const demo=number===0
  const issued=!!doc?.id
  const items=doc?.items.map((line,i)=>({...line,rate:rates[i]}))
  const vat=doc && breakdown(items,doc.total)
  useEffect(()=>{
    const node=ref.current
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{
    let active=true
    const source=demo ? Promise.resolve(demoInvoice('Cliente final')) : billing('read',{number})
    source.then(data=>{
      if (!active) return
      set(data);edit({type:'ruc',...data.buyer});rate(data.items.map(i=>i.rate))
    }).catch(e=>{if(active)fail(e.message)})
    return ()=>{active=false}
  },[number,version,demo])
  async function run(action) {
    if (busy) return
    if (!issued && (demo || action==='simulate') && (!vat || (doc.channel==='Reventa' && !confirmed))) return
    lock(true);fail('');say('')
    try {
      let response
      if(demo) {
        response=issued?{...doc,adjustment:action,reason,adjustedAt:new Date().toISOString(),adjustmentId:'demo-aj'}:
          {...doc,items,buyer,vat,createdAt:new Date().toISOString(),id:'demo'}
      } else {
        response=await billing(action,{number,buyer,original:doc.items,rates,verifyRetail:confirmed,issuer:doc.issuer,total:doc.total,id:doc.id,reason})
        changed?.()
      }
      set(response);edit(response.buyer);choose('')
      if (!response.id) say('Datos guardados para este pedido.')
      else if(action==='simulate') say(demo?'Ejemplo temporal. Al cerrar se descarta.':'Simulación guardada. El cobro original se mantiene.')
    } catch(e) {fail(e.message)}
    finally {lock(false)}
  }
  const cancel=()=>{if(!busy)close()}
  return createPortal(<>
    <dialog ref={ref} className={'bill bill-dialog cam-workspace'+(changed?' bill-desk-dialog':'')} aria-labelledby="bill-title" onCancel={e=>{e.preventDefault();cancel()}}>
      <header><div><small>{demo?'Ejemplo sin venta':'Pedido '+number} · Pruebas</small>
        <h2 id="bill-title">{issued?'Comprobante de prueba':changed&&doc?.canSimulate?'Preparar simulación':'Datos de facturación'}</h2></div>
        <button type="button" aria-label="Cerrar facturación" onClick={cancel}><X size={22}/></button>
      </header>
      <div className="bill-body">
        {!doc && !error && <p role="status">Cargando pedido…</p>}
        {doc && !issued && <form onSubmit={e=>{e.preventDefault();run(e.nativeEvent.submitter?.value||'buyer')}}>
          <p className="bill-note">Modo de prueba · Sin validez fiscal. No se envía a la DNIT.</p>
          <fieldset disabled={busy}>
            {demo?<label>Tipo de venta<select value={doc.channel} onChange={e=>{set({...doc,channel:e.target.value});verify(false)}}>
              {['Cliente final','Mayorista','Reventa'].map(c=><option key={c}>{c}</option>)}
            </select></label>:<h3>{doc.channel} · {formatGs(doc.total)}</h3>}
            <Identity value={buyer} change={v=>{edit(v);verify(false);say('')}} lookup={doc.admin&&!demo}/>
            <h3>Productos e IVA incluido</h3>
            {items.map((row,i)=><div className="bill-line" key={row.item}><div>{row.name}<small>{row.qty} × {formatGs(row.price)}</small></div>
              <div><b>{formatGs(row.amount)}</b>
                {doc.items[i].rate==null||demo?<RatePicker label={'IVA de '+row.name} value={row.rate} change={v=>rate(r=>r.map((a,k)=>k===i?v:a))}/>:<small>{rateName(row.rate)}</small>}
              </div></div>)}
            <div className="bill-summary"><div>Total <strong>{formatGs(doc.total)}</strong></div>
              {vat && <div>IVA incluido <b>{formatGs(vat.total)}</b></div>}</div>
            {!vat && <p className="bill-note">{rates.includes(null)?'Elegí las tasas pendientes solo para esta prueba.':'Revisá los importes. El detalle debe coincidir con el cobro.'}</p>}
            {doc.channel==='Reventa' && doc.canSimulate && <label className="bill-check">
              <input type="checkbox" checked={confirmed} onChange={e=>verify(e.target.checked)}/>
              Revisé quién recibe el comprobante y el importe total al cliente. Esta simulación no descuenta la comisión.
            </label>}
            {!doc.canSimulate && <p>Podés guardar los datos del pedido. La prueba se prepara en Caja o Administración tras el cobro.</p>}
            {doc.canSimulate && <button type="submit" value="simulate" className="bill-main" disabled={!vat||(doc.channel==='Reventa'&&!confirmed)}>Simular factura</button>}
            {!demo && !['returned','cancelled'].includes(doc.saleStatus) && <button type="submit" value="buyer">Guardar datos del pedido</button>}
          </fieldset>
        </form>}
        {issued && <>
          <Paper doc={doc}/>
          <button type="button" className="bill-main" onClick={()=>window.print()}><Printer size={17}/> Imprimir prueba o guardar PDF</button>
          {doc.admin && !doc.adjustment && (adjust?<form onSubmit={e=>{e.preventDefault();run(adjust)}}>
            <label>Motivo {adjust==='void'?'de la anulación':'del crédito total'}<input required minLength={4} maxLength={250} value={reason} onChange={e=>explain(e.target.value)}/></label>
            <small>Solo afecta a esta simulación. No devuelve dinero ni repone stock.</small>
            <button disabled={busy}>Confirmar {adjust==='void'?'anulación':'nota de crédito'} de prueba</button>
            <button type="button" disabled={busy} onClick={()=>choose('')}>Volver</button>
          </form>:<div className="bill-actions">
            <button type="button" onClick={()=>choose('credit')}>Simular nota de crédito</button>
            <button type="button" onClick={()=>choose('void')}>Anular prueba</button>
          </div>)}
        </>}
        {busy && <p role="status">Guardando…</p>}
        {error && <p role="alert">{error} {!doc && <button type="button" onClick={()=>{fail('');refresh(v=>v+1)}}>Reintentar</button>}</p>}
        {info && <p role="status">{info}</p>}
      </div>
    </dialog>
    {issued && <div className="bill-print"><Paper doc={doc}/></div>}
  </>,document.body)
}
