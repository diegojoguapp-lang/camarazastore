import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Expand, FlaskConical, Truck, X } from 'lucide-react'
import { billing } from '../../components/Billing'
import { SaleReview } from './BillingSifen'
import { breakdown, rateName } from '../../lib/billing'
import { formatGs, getDisplayImageUrl, imageFallback } from '../../lib/utils'
import { paymentMethodLabel } from '../../lib/salesConstants'
import { formatDatePy } from '../../lib/dateUtils'
import { supabase } from '../../lib/supabase'

export function billingDate(value) {
  const day = formatDatePy(value, {day:'numeric',month:'short'})
  const time = formatDatePy(value, {hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  return day + ' · ' + time
}

export function ProductPhoto({ url }) {
  const src = getDisplayImageUrl(url, { width:120, height:120, resize:'contain' })
  function fallback(e) {
    const failed = e.currentTarget.getAttribute('src')
    if (failed === '/placeholder.svg') return
    if (url && failed === src && url !== src) e.currentTarget.src = url
    else imageFallback(e)
  }
  return <img className="bf-photo" src={src} alt="" width="40" height="40" loading="lazy" decoding="async" onError={fallback}/>
}

// Match the snapshot by sale line ID. Prices and taxes come exclusively from billing_desk.
async function salePhotos(number, signal) {
  const {data} = await supabase.from('sales')
    .select('product:products(main_image_url),items:sale_items(id,product:products(main_image_url))')
    .eq('sale_number', number).abortSignal(signal).maybeSingle()
  const images = new Map([['legacy',data?.product?.main_image_url]])
  for (const line of data?.items || []) images.set(line.id, line.product?.main_image_url)
  return images
}

function Receipt({ row, doc, photos }) {
  const vat = doc.vat || breakdown(doc.items,doc.total)
  const buyer = doc.buyer || {}
  return <article className="bf-receipt">
    <header className="bf-between">
      <strong className="bf-brand">Camaraza<span>.</span></strong>
      <div><b>Venta #{row.number}</b><small>{billingDate(row.date)}</small></div>
    </header>
    <div className="bf-buyer">
      <small>Receptor</small><b>{buyer.name || row.name}</b>
      <div>{buyer.document ? (buyer.type==='ruc'?'RUC ':'CI ')+buyer.document : 'Documento pendiente'} · {doc.channel}</div>
    </div>
    <div className="bf-products">{doc.items.map(line=><div className="bf-product" key={line.item}>
      {line.item==='delivery'?<span className="bf-photo"><Truck/></span>:<ProductPhoto url={photos?.get(line.item)}/>}
      <div>{line.name}<small>{line.qty} × {formatGs(line.price)} · {rateName(line.rate)}</small></div>
      <b>{formatGs(line.amount)}</b>
    </div>)}</div>
    <div className="bf-amounts">
      <div>Medio de pago <b>{doc.method==='mixed'?'Efectivo + transferencia':paymentMethodLabel(doc.method)}</b></div>
      <div>IVA incluido <b>{vat?formatGs(vat.total):'Por definir'}</b></div>
      <div>Total <strong>{formatGs(doc.total)}</strong></div>
    </div>
    {doc.adjustment&&<p className="bf-warning">{doc.adjustment==='credit'?'Crédito total':'Simulación anulada'} · {doc.reason}</p>}
  </article>
}

function Enlarged({ row, close, children }) {
  const dialog=useRef(null)
  useEffect(()=>{
    const node=dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  return <dialog className="bf-enlarged" aria-label={'Vista previa de la venta '+row.number} ref={dialog}
    onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}}>
    <div>
      <div className="bf-between bf-panel-title"><h2>Vista previa</h2><button className="bf-icon" onClick={close} aria-label="Cerrar vista previa"><X/></button></div>
      {children}
    </div>
  </dialog>
}

export function BillingPreview({ row, back, open, setup }) {
  const [doc, setDoc]=useState(null)
  const [photos, setPhotos]=useState(null)
  const [expanded, expand]=useState(false)
  const [error, fail]=useState('')
  const [attempt, retry]=useState(0)
  const number=row.number
  useEffect(()=>{
    const request=new AbortController()
    const {signal}=request
    billing('read',{number}).then(result=>{
      if (!signal.aborted) setDoc(result)
    }).catch(err=>{if (!signal.aborted) fail(err.message)})
    salePhotos(number,signal).then(result=>{
      if (!signal.aborted) setPhotos(result)
    }).catch(()=>{}) // Missing catalog images must not block access to a receipt.
    return ()=>request.abort()
  },[number,attempt])
  const content=doc&&<>
    <div className="bf-well">
      <Receipt row={row} doc={doc} photos={photos}/>
      <small className="bf-watermark"><FlaskConical/> Simulación sin valor fiscal</small>
    </div>
    <div className="bf-cta">
      <button className="bf-primary" onClick={()=>{expand(false);open(number)}}>
        {doc.id?'Ver comprobante':doc.canSimulate?'Preparar simulación':'Ver datos de facturación'} <ArrowRight/>
      </button>
      {doc.admin&&doc.saleStatus==='delivered_paid'&&!doc.adjustment&&<SaleReview number={number} setup={()=>{expand(false);setup()}}/>}
    </div>
  </>
  return <section className="bf-preview bf-surface" aria-label={'Venta '+number}>
    <button className="bf-back" onClick={back}><ArrowLeft/>Volver a ventas</button>
    <div className="bf-between bf-panel-title"><h2>Vista previa</h2>
      <button className="bf-icon" disabled={!doc} aria-label="Ampliar vista previa" onClick={()=>expand(true)}><Expand/></button>
    </div>
    {error?<div role="alert" className="bf-empty">{error}<button onClick={()=>{fail('');retry(n=>n+1)}}>Reintentar</button></div>:
      !doc?<p className="bf-empty" role="status">Cargando venta #{number}…</p>:content}
    {expanded&&<Enlarged row={row} close={()=>expand(false)}>{content}</Enlarged>}
  </section>
}
