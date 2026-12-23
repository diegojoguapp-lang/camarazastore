import { getProducts } from '../../lib/api'
import { catalogAvailability, resalePrices } from '../../lib/resellerCatalog'
import { compact } from '../../logistics/model'
import '../../styles/order-flows.css'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Eye, Minus, Plus, Share2, ShoppingBag } from 'lucide-react'
import { SellerShell, Load, Row } from '../../components/SellerShell'
import { callStore, seller, useResource } from '../../lib/storefront'
import { digits, moneyInput, phone, reconcile, shopSlug } from '../../lib/sellerTools'
import { copyToClipboard, formatGs, getDisplayImageUrl, imageFallback } from '../../lib/utils'

const readShop = () => seller('read')
const loadPublic = k => callStore('personal_store',{k})
const empty = {name:'',slug:'',phone:'',photo:''}

function Identity({ shop, children }) {
  return <div className="rs-identity">
    {shop.photo ? <img src={shop.photo} alt=""/> : <b>{shop.name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase()}</b>}
    <div><strong>{shop.name}</strong><small>{children}</small></div>
  </div>
}

async function avatar(file) {
  if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size>10000000) throw new Error('Elegí una imagen JPG, PNG o WebP de hasta 10 MB.')
  const img = await createImageBitmap(file)
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=240
  const size = Math.min(img.width,img.height)
  canvas.getContext('2d').drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,240,240)
  img.close()
  return canvas.toDataURL('image/jpeg',.8)
}

function Profile({ shop, save, cancel, busy }) {
  const [form,set]=useState(shop || empty)
  const [reading,read]=useState(false)
  const [warning,warn]=useState('')
  async function photo(file) {
    if(!file)return
    read(true)
    warn('')
    try { const photo=await avatar(file); set(f=>({...f,photo})) }
    catch { warn('Elegí una foto JPG, PNG o WebP de hasta 10 MB.') }
    finally { read(false) }
  }
  return <form className="rs-box rs-form" onSubmit={e=>{e.preventDefault();save('profile',{...form,phone:phone(form.phone),slug:shopSlug(form.slug || form.name)})}}>
    <h2>Datos de tu tienda</h2>
    <label>Nombre de la tienda<input required minLength={2} maxLength={60} value={form.name} onChange={e=>set({...form,name:e.target.value})}/></label>
    <label>WhatsApp comercial<input required type="tel" placeholder="09XX XXX XXX" maxLength={22} value={form.phone} onChange={e=>set({...form,phone:e.target.value})}/></label>
    <label>Enlace permanente<input disabled={!!shop} placeholder={shopSlug(form.name) || 'mi-tienda'} maxLength={38} value={form.slug} onChange={e=>set({...form,slug:e.target.value})}/></label>
    <small>camarazareventa.com/tienda/{shopSlug(form.slug || form.name)}</small>
    <label>Foto opcional<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>photo(e.target.files[0])}/></label>
    {form.photo && <button type="button" onClick={()=>set({...form,photo:''})}>Quitar foto</button>}
    {warning && <small role="alert">{warning}</small>}
    <p>{shop?.live ? 'Al guardar se pausará el enlace hasta que vuelvas a publicar.' : 'Podrás revisar todo antes de activar tu enlace.'}</p>
    <button className="rs-btn" disabled={busy||reading}>Guardar datos</button>
    {shop && <button type="button" onClick={cancel}>Cancelar</button>}
  </form>
}

function Manage({ data, replace }) {
  const {shop,products}=data
  const [screen,go]=useState('')
  const [edit,choose]=useState('')
  const [price,setPrice]=useState(0)
  const [busy,setBusy]=useState(false)
  const [message,say]=useState('')
  const url=shop && location.origin+'/tienda/'+shop.slug
  const visible=products.filter(p=>p.available>0)
  async function save(action,payload) {
    if(busy)return
    setBusy(true)
    say('')
    try {
      replace(await seller(action,payload))
      choose('')
      go('')
      say(action==='add_many' ? 'Selección guardada. Los precios anteriores se conservaron.' : action==='publish' ? payload.live ? 'Tu tienda ya está publicada.' : 'Tienda pausada.' : 'Cambios guardados.')
    } catch(e){ say(e.message) }
    finally { setBusy(false) }
  }
  async function share() {
    try {
      if(navigator.share) await navigator.share({title:shop.name,url})
      else say(await copyToClipboard(url) ? 'Enlace copiado.' : url)
    } catch(e){ if(e.name!=='AbortError') say(url) }
  }
  if(screen==='preview')return <div className="rs-page">
    <button className="rs-back" onClick={()=>go('')}><ArrowLeft/> Salir de la vista previa</button>
    <Shopfront data={{...shop,products:visible}} preview/>
  </div>
  if(screen==='add')return <ShopPicker {...{products,save,busy,message}} close={()=>go('')}/>
  return <div className="rs-page">
    <h1>Mi tienda</h1>
    {(!shop||screen==='edit') ? <Profile shop={shop} busy={busy} save={save} cancel={()=>go('')}/> :
      <>
        <Identity shop={shop}>camarazareventa.com/tienda/{shop.slug}</Identity>
        <div className="rs-heading"><span>{shop.live?'Publicada':'En pausa'}</span><button onClick={()=>go('edit')}>Editar datos</button></div>
        <button className="rs-btn" onClick={()=>{go('preview');window.scrollTo(0,0)}}><Eye/> Ver como cliente</button>
        {shop.live ? <>
          <button className="rs-btn light" onClick={share}><Share2/> Compartir mi tienda</button>
          <div className="rs-heading"><a href={url} target="_blank" rel="noreferrer">Abrir enlace</a><button disabled={busy} onClick={()=>save('publish',{live:false})}>Pausar tienda</button></div>
        </> : visible.length>0 && <div className="rs-box rs-form">
          <p>Al publicar, cualquier persona con el enlace verá tu nombre comercial, foto, WhatsApp +{shop.phone} y precios de venta.</p>
          <button className="rs-btn" disabled={busy} onClick={()=>save('publish',{live:true})}>Confirmar y publicar</button>
        </div>}
      </>}
    {message && <p className="rs-notice" role="status">{message}</p>}
    <div className="rs-heading"><h2>Mis productos</h2>{shop&&<button className="rs-btn" onClick={()=>{say("");go("add")}}>+ Agregar producto</button>}</div>
    <p>{products.length?'Tocá un producto para cambiar su precio.':shop?'Elegí varios productos para empezar.':'Guardá los datos de tu tienda para agregar productos.'}</p>
    <div className="rs-list">{products.map(p=><div key={p.id}>
      <Row title={p.name} photo={p.photo} amount={formatGs(p.price)}
        hint={p.paused?'En pausa':p.available ? 'Precio al cliente' : p.price<p.base?'En pausa · Subió la base':'En pausa · Sin disponibilidad'}
        onClick={()=>{choose(edit===p.id?'':p.id);setPrice(p.price);say('')}}/>
      {edit===p.id && <form className="rs-form" onSubmit={e=>{e.preventDefault();save('price',{id:p.id,price})}}>
        <label>Tu precio en Gs.<input inputMode="numeric" maxLength={11} value={moneyInput(price)} onChange={e=>setPrice(digits(e.target.value))}/></label>
        <small>Base {formatGs(p.base)} {price>=p.base && p.base>0 && '· Ganancia '+formatGs(price-p.base)}</small>
        <button className="rs-btn" disabled={busy||!p.base||price<p.base}>Guardar precio</button>
        <button type="button" disabled={busy} onClick={()=>save('pause_item',{id:p.id,paused:!p.paused})}>{p.paused?'Reactivar':'Pausar producto'}</button>
        <button type="button" disabled={busy} onClick={()=>save('remove',{id:p.id})}>Quitar de mi tienda</button>
      </form>}
    </div>)}</div>
  </div>
}

export function SellerShop() {
  const resource=useResource(readShop)
  return <SellerShell><Load resource={resource}>{data=><Manage data={data} replace={resource.replace}/>}</Load></SellerShell>
}

export function CustomerShop() {
  const {slug}=useParams()
  const resource=useResource(loadPublic,slug)
  return <main className="rs-shell"><div className="rs-content rs-page">
    <Load resource={resource}>{data=>data ? <Shopfront key={slug} data={data} reload={resource.reload}/> :
      <p className="rs-notice">Esta tienda no está disponible en este momento.</p>}</Load>
  </div></main>
}

function restore(key) {
  try {
    const draft=JSON.parse(localStorage.getItem(key))
    if(Array.isArray(draft?.cart)&&draft.cart.every(p=>p?.id)&&draft.token) return draft
  }catch { /* El carrito sigue disponible en memoria. */ }
  return { cart:[], token:crypto.randomUUID() }
}

function Shopfront({data,preview=false,reload}) {
  const storage='cam:cart:'+data.slug
  const [draft,setDraft]=useState(()=>preview ? {cart:[]} : restore(storage))
  const [review,open]=useState(false)
  const [customer,setName]=useState('')
  const [contact,setContact]=useState('')
  const [notice,say]=useState('')
  const [receipt,done]=useState(null)
  const lock=useRef(false)
  const [sending,setSending]=useState(false)
  const {changed,lines,total}=reconcile(draft.cart,data.products)
  const count=lines.reduce((n,p)=>n+p.qty,0)
  const wa='https://wa.me/'+data.phone
  function update(cart) {
    const next={cart:cart.map(({id,price,qty})=>({id,price,qty})), token:crypto.randomUUID()}
    setDraft(next)
    if(!preview)try{localStorage.setItem(storage,JSON.stringify(next))}catch { /* memoria */ }
    say('')
  }
  function quantity(p,qty) {
    const items=lines.filter(i=>i.id!==p.id)
    if(items.length>=50&&qty>0)return say('Podés agregar hasta 50 productos distintos.')
    update(qty>0?[...items,{...p,qty}]:items)
  }
  function toggle(value){open(value);window.scrollTo(0,0)}
  async function checkout(e) {
    e.preventDefault()
    if(lock.current||preview||!lines.length||changed)return
    lock.current=true
    setSending(true)
    say('')
    try {
      const r=await callStore('personal_order',{k:data.slug,token:draft.token,buyer:customer.trim(),phone_number:phone(contact),cart:draft.cart})
      const message=['Hola, soy '+customer.trim()+'. Mi pedido es '+r.ref+'.',...lines.map(p=>p.qty+' × '+p.name),'Total de productos '+formatGs(r.total),'¿Coordinamos la entrega?'].join('\n')
      done({...r,link:wa+'?text='+encodeURIComponent(message)})
      update([])
      window.scrollTo(0,0)
    }catch(err){say(err.message);reload()}
    finally{setSending(false);lock.current=false}
  }
  if(receipt)return <div className="rs-box rs-form">
    <h1>Pedido {receipt.ref}</h1><strong>{formatGs(receipt.total)}</strong>
    <p>{data.name} recibió tu solicitud. Falta confirmar la disponibilidad y coordinar la entrega.</p>
    <a className="rs-btn" href={receipt.link} target="_blank" rel="noreferrer">Continuar en WhatsApp</a>
    <button onClick={()=>{done(null);toggle(false)}}>Volver a la tienda</button>
  </div>
  return <>
    <Identity shop={data}><a href={wa} target="_blank" rel="noreferrer" onClick={e=>preview && e.preventDefault()}>Pedidos por WhatsApp</a></Identity>
    {review && <button className="rs-back" disabled={sending} onClick={()=>toggle(false)}><ArrowLeft/> Seguir eligiendo</button>}
    {changed && <div role="alert" className="rs-box">Cambió el precio o el stock. Revisá el carrito actualizado.
      <button className="rs-btn" onClick={()=>{if(review)update(lines);toggle(true)}}>{review?'Aceptar cambios':'Revisar carrito'}</button></div>}
    {notice && <p className="rs-notice" role="alert">{notice}</p>}
    {!data.products.length && <p>Por ahora no hay productos disponibles.</p>}
    <div className={'rs-grid'+(review?' review':'')}>{(review?lines:data.products).map(p=>{
      const qty=lines.find(i=>i.id===p.id)?.qty || 0
      return <article className="rs-box" key={p.id}>
        <img src={getDisplayImageUrl(p.photo,{width:560,height:500,resize:'contain'})} loading="lazy" alt="" onError={imageFallback}/>
        <div><h2>{p.name}</h2><small>{qty===p.available?'Máximo disponible':'Disponible'}</small>
          <strong>{formatGs(p.price)}{review&&qty>1?' c/u':''}</strong></div>
        {qty ? <div className="rs-step">
          <button disabled={sending||changed} aria-label={'Restar '+p.name} onClick={()=>quantity(p,qty-1)}><Minus/></button>
          <b>{qty}</b><button disabled={qty>=p.available||sending||changed} aria-label={'Sumar '+p.name} onClick={()=>quantity(p,qty+1)}><Plus/></button>
        </div> : <button className="rs-btn" disabled={changed} onClick={()=>quantity(p,1)}><Plus/> Agregar</button>}
      </article>
    })}</div>
    {review ? !lines.length ? <p>Tu carrito está vacío.</p> : <form className="rs-form rs-box" onSubmit={checkout}>
      <div className="rs-heading"><h2>Total de productos</h2><strong>{formatGs(total)}</strong></div>
      <p>El envío se coordina aparte. Tu pedido queda pendiente de confirmación.</p>
      {preview ? <p>Vista previa · No se envían pedidos.</p> : <>
        <label>Tu nombre<input required minLength="2" maxLength="80" autoComplete="name" value={customer} onChange={e=>setName(e.target.value)}/></label>
        <label>Tu WhatsApp<input required type="tel" autoComplete="tel" maxLength={22} placeholder="09XX XXX XXX" value={contact} onChange={e=>setContact(e.target.value)}/></label>
        {notice && <p role="alert">{notice}</p>}
        <button className="rs-btn" disabled={changed||sending}>{sending?'Confirmando…':'Confirmar pedido'}</button>
      </>}
    </form> : <div className={'rs-cart'+(preview?' preview':'')}><button className="rs-btn" onClick={()=>toggle(true)}><ShoppingBag/> Ver carrito ({count}) · {formatGs(total)}</button></div>}
  </>
}

function ShopPicker({products,save,busy,message,close}){
  const [rows,put]=useState(null)
  const [term,query]=useState('')
  const [cat,filter]=useState('')
  const [prices,set]=useState({})
  const [review,check]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{let ok=true
    getProducts().then(data=>{if(ok)put(data)}).catch(()=>{if(ok)warn('No pudimos abrir el catálogo. Volvé a intentar.')})
    return ()=>{ok=false}
  },[])
  const has=new Set(products.map(p=>p.id))
  const chosen=Object.keys(prices)
  const change=(id,value)=>set(prev=>{const next={...prev}; if(value===null)delete next[id];else next[id]=value; return next})
  const selected=p=>Object.hasOwn(prices,p.id)
  const visible=rows?.filter(p=>review?selected(p):(!cat||p.category===cat)&&compact([p.name,p.model,p.sku,p.brand,p.barcode].join(' ')).includes(compact(term.trim())))
  function submit(e){
    e.preventDefault()
    if(!review){check(true);window.scrollTo(0,0);return}
    save('add_many',{lines:chosen.map(id=>({id,price:Number(prices[id])}))})
  }
  return <form className="rs-page rs-form picker-batch" onSubmit={submit}>
    <button type="button" onClick={review?()=>check(false):close}>← {review?'Seguir eligiendo':'Mi tienda'}</button>
    <h1>{review?'Revisá tus precios':'Agregar productos'}</h1>
    {!review&&<><input type="search" value={term} placeholder="Nombre, código o modelo" aria-label="Buscar productos" onChange={e=>query(e.target.value)}/>
      <select aria-label="Categoría" value={cat} onChange={e=>filter(e.target.value)}><option value="">Todas las categorías</option>
        {[...new Set(rows?.map(p=>p.category).filter(Boolean))].sort().map(t=><option key={t}>{t}</option>)}</select></>}
    {error&&<p role="alert">{error}</p>}
    {!rows&&!error?'Cargando…':!visible?.length&&'Sin productos para mostrar.'}
    {visible?.map(p=>{
      const {base,suggested}=resalePrices(p)
      const stock=catalogAvailability(p)
      const disabled=has.has(p.id)||stock.state!=='available'||!base
      return <div key={p.id} className="pick-item">
        <label><input type="checkbox" disabled={disabled||busy} checked={has.has(p.id)||selected(p)} onChange={e=>change(p.id,e.target.checked?(suggested>=base?suggested:''):null)}/>
          <img src={getDisplayImageUrl(p.main_image_url,{width:130,height:130})} alt="" loading="lazy" onError={imageFallback}/>
          <span><b>{p.name}</b><small>{has.has(p.id)?'Ya está en tu tienda':stock.label}</small>
          <small>Base {formatGs(base)} · Sugerido {suggested?formatGs(suggested):'—'}</small></span></label>
        {review&&<label>Tu precio
          <input inputMode="numeric" required value={moneyInput(prices[p.id])} onChange={e=>change(p.id,digits(e.target.value))}/>
          {Number(prices[p.id])<base?'Revisá la base':formatGs(prices[p.id]-base)+' de ganancia'}</label>}
      </div>
    })}
    <div className="pick-foot">{message&&<p role="alert">{message}</p>}
      <button className="rs-btn" disabled={busy||!chosen.length||chosen.length>200||review&&visible?.some(p=>Number(prices[p.id])<resalePrices(p).base)}>
      {review?'Agregar':'Revisar'} {chosen.length} {chosen.length===1?'producto':'productos'}</button></div>
  </form>
}

function Request({order,reload}) {
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const navigate=useNavigate()
  async function decide(decision) {
    if(busy)return
    const message= '¿Descartar esta solicitud?'
    if(!window.confirm(message))return
    wait(true)
    try {
      const result=await seller('resolve',{decision,ref:order.ref})
      if(result.sale)navigate('/panel/ventas/'+result.sale)
      else reload()
    }catch(e){fail(e.message)}
    finally{wait(false)}
  }
  return <details className="rs-box">
    <summary className="rs-heading"><span>Pedido {order.ref}<small>{order.customer} · Por confirmar</small></span><strong>{formatGs(order.total)}</strong></summary>
    <div className="rs-form">
      <small>{new Date(order.created).toLocaleString('es-PY',{timeZone:'America/Asuncion'})}</small>
      {order.lines.map(p=><div key={p.id}><b>{p.qty} × {p.name}</b><small>{formatGs(p.price)} c/u · Ganancia posible {formatGs(p.qty*(p.price-p.base))}</small></div>)}
      <a href={'https://wa.me/'+order.contact+'?text='+encodeURIComponent('Hola, te escribo por tu pedido '+order.ref+'. ¿Coordinamos la entrega?')} target="_blank" rel="noreferrer">Contactar por WhatsApp</a>
      <button className="rs-btn" disabled={busy} onClick={()=>navigate('/panel/pedidos/nuevo',{state:{consultation:order}})}>Completar y enviar a Camaraza</button>
      <button disabled={busy} onClick={()=>decide('decline')}>Descartar solicitud</button>
      {error && <p role="alert">{error}</p>}
    </div>
  </details>
}
export function StoreRequests() {
  const orders=useResource(seller,'orders')

  return <section className="rs-page rs-inline">

    <div className="rs-heading"><h2>Desde mi tienda</h2><button onClick={orders.reload}>Actualizar</button></div>
    <Load resource={orders}>{rows=>rows.length?rows.map(r=><Request key={r.ref} order={r} reload={orders.reload}/>):<p>Sin solicitudes por confirmar.</p>}</Load>
    <h2>Mis pedidos</h2>
  </section>
}
