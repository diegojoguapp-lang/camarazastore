import { BillingButton } from '../components/Billing'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ResaleProducts, SellerField, resaleTotals } from './WebResale'
import { supabase } from '../lib/supabase'
import { signOut } from '../lib/roles'
import { getRetailProducts } from '../lib/storefrontApi'
import { formatGs } from '../lib/utils'
import { saleCode } from '../lib/businessOperations'
import { customerWhatsApp } from '../lib/operationDates'
import { formatDateTimePy } from '../lib/dateUtils'
import { saleStatusLabel } from '../lib/salesConstants'
import './webSales.css'

function readPending(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) } catch { return null }
}

export function WebSales({profile}) {
  const [params]=useSearchParams()
  const cashier=profile.role==='cashier'
  const canCharge=cashier || profile.role==='admin'
  const key = 'camaraza.retiro.' + profile.id
  const [pending,setPending] = useState(() => readPending(key))
  const [creating,setCreating] = useState(Boolean(pending) || params.get('reventa')==='1' || cashier)
  const [resale,setResale] = useState(pending ? Boolean(pending.seller) : cashier || params.get('reventa')==='1')
  const [seller,setSeller] = useState(pending?.seller || null)
  const [name,setName] = useState(pending?.p_name || '')
  const [phone,setPhone] = useState(pending?.p_phone || '')
  const [lines,setLines] = useState(pending?.p_items || [])
  const [term,setTerm] = useState('')
  const [products,setProducts] = useState([])
  const [search,setSearch] = useState('')
  const [offset,setOffset] = useState(0)
  const [orders,setOrders] = useState([])
  const [refresh,setRefresh] = useState(0)
  const [loading,setLoading] = useState(true)
  const [saved,setSaved] = useState(null)
  const [notice,setNotice] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const sending = useRef(false)
  const locked = busy || Boolean(pending)

  useEffect(() => {
    if (creating) return
    let active = true
    setLoading(true)
    const timer = setTimeout(async () => {
      const result = await supabase.rpc(cashier?'web_cashier_pickups':'web_pickup_orders',{p_search:search.trim(),p_offset:offset})
      if (!active) return
      setOrders(result.data || [])
      if (result.error) setError('No se pudieron cargar los retiros.')
      setLoading(false)
    },180)
    return () => { active=false; clearTimeout(timer) }
  },[search,offset,refresh,creating,cashier])

  useEffect(() => {
    let active = true
    setProducts([])
    if (!creating || resale || term.trim().length<2) return
    const timer = setTimeout(async () => {
      try {
        const matches = await getRetailProducts({search:term,availableOnly:true})
        if (active) { setProducts(matches.slice(0,15)); setNotice(matches.length ? '' : 'Sin productos disponibles con ese nombre.') }
      } catch { if (active) setError('No se pudieron buscar los productos.') }
    },200)
    return () => { active=false; clearTimeout(timer) }
  },[creating,term,resale])

  function start(isResale) {
    if (resale!==isResale) {
      if ((lines.length || seller || name || phone) && !window.confirm('¿Descartar los datos del pedido anterior?')) return
      setLines([]);setSeller(null);setName('');setPhone('');setTerm('')
    }
    setResale(isResale);setError('');setNotice('');setSaved(null);setCreating(true)
  }

  function add(product) {
    setLines(old => old.some(line=>line.id===product.id)
      ? old.map(line=>line.id===product.id ? {...line,qty:Math.min(9999,Number(line.qty)+1)} : line)
      : [...old,{id:product.id,name:product.name,qty:1,price:product.retail_price}])
    setTerm(''); setNotice('')
  }
  const total=lines.reduce((sum,line)=>sum+line.price*Number(line.qty),0)
  const {commission,invalid}=resale ? resaleTotals(lines) : {}
  const incomplete=!lines.length || (resale && (!seller || invalid || total>999999999999))
  async function submit(event) {
    event.preventDefault()
    if (sending.current || incomplete) return
    sending.current=true; setBusy(true); setError('')
    try {
      const request=pending || {p_request:crypto.randomUUID(),p_name:name.trim(),p_phone:phone.trim(),p_items:lines,...(resale?{seller}:{})}
      sessionStorage.setItem(key,JSON.stringify(request))
      setPending(request)
      const result=request.seller
        ? await supabase.rpc('web_create_resale',{
          p_request:request.p_request,p_name:request.p_name,p_phone:request.p_phone,p_reseller:request.seller.id,
          p_items:request.p_items.map(({id,qty,base,price})=>({id,qty,base,price})),
        })
        : await supabase.rpc('web_create_pickup',request)
      if (result.error) {
        if (/^[A-Z0-9]{5}$/.test(result.error.code || '')) {
          sessionStorage.removeItem(key);setPending(null)
        }
        throw result.error
      }
      setSaved({sale_number:result.data,phone:request.p_phone,name:request.p_name,total,seller:request.seller})
      sessionStorage.removeItem(key);setPending(null);setCreating(false)
      setLines([]);setSeller(null);setName('');setPhone('');setTerm('');setOffset(0);setSearch('');setNotice('');setRefresh(n=>n+1)
    } catch (err) { setError(err.message || 'Reintentá para recuperar el mismo pedido.') }
    finally { sending.current=false;setBusy(false) }
  }
  const share=saved && customerWhatsApp(saved.phone)
  return <main className="web-desk cam-workspace">
    <header><div><small>{profile.full_name}</small><h1>Ventas web</h1></div>
      <div className="row-actions">{canCharge && !busy && <Link to="/admin/caja">Volver a Caja</Link>}
      {profile.role==='admin' && <Link to="/admin">Administración</Link>}
      <button disabled={busy} onClick={async()=>{try { await signOut();window.location.assign('/login') } catch {setError('No se pudo cerrar la sesión.')}}}>Cerrar sesión</button></div></header>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {saved && !creating && <section className="web-confirmation" role="status"><h2>{saleCode(saved)}</h2><p>{saved.name} · {saved.phone}</p><p><strong>{formatGs(saved.total)}</strong> · Pendiente de cobro en Caja</p>
      {saved.seller && <p>Revendedor · {saved.seller.name} · {saved.seller.code}</p>}
      <div className="row-actions">
      {canCharge && <Link className="primary-button" to={'/admin/caja?pedido='+saved.sale_number}>Cobrar en Caja</Link>}
      <button onClick={async()=>{try {await navigator.clipboard.writeText(saleCode(saved));setNotice('Número copiado.')} catch {setNotice(saleCode(saved))}}}>Copiar número</button>
      {share && <a href={share+'?text='+encodeURIComponent('Tu pedido '+saleCode(saved)+' de Camaraza Store es para retiro en el local. En Caja podés indicar este número o tu celular.')} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>}</div></section>}
    {creating ? <form onSubmit={submit}>
      <section className={resale?'web-resale':''}><h2>{resale?'Venta de revendedor':'Crear pedido para retiro'}</h2>
        {resale && <p>Retiro en el local · El cliente paga en Caja.</p>}
        <fieldset disabled={locked}>
        {resale && <SellerField seller={seller} onChange={setSeller}/>}
        <div className="web-fields"><label>Nombre del cliente<input required maxLength={180} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>Celular<input required type="tel" maxLength={32} value={phone} onChange={e=>setPhone(e.target.value)}/></label></div>
        {resale ? <ResaleProducts lines={lines} setLines={setLines}/> : <>
        <label>Buscar producto<input type="search" placeholder="Nombre del producto" value={term} onChange={e=>setTerm(e.target.value)} /></label>
        {products.map(p=><button type="button" className="web-product" key={p.id} onClick={()=>add(p)}>{p.main_image_url && <img src={p.main_image_url} alt=""/>}{p.name}<b>{formatGs(p.retail_price)}</b> +</button>)}
        {lines.map(line=><div className="web-line" key={line.id}><strong>{line.name}</strong>
          <input aria-label={'Cantidad de '+line.name} type="number" min="1" max="9999" required value={line.qty} onChange={e=>setLines(old=>old.map(item=>item.id===line.id?{...item,qty:e.target.value===''?'':Number(e.target.value)}:item))}/>
          <span>{formatGs(line.price*line.qty)}</span><button type="button" aria-label={'Quitar '+line.name} onClick={()=>setLines(old=>old.filter(item=>item.id!==line.id))}>Quitar</button></div>)}
        </>}
      </fieldset>
      {resale && lines.length>0 && !seller && <p>Elegí el revendedor para asignarle la comisión.</p>}
      {total>999999999999 && <p role="alert">El total supera el límite de cobro en Caja.</p>}
      <footer><div><b>Total {formatGs(total)}</b>
        {resale && lines.length>0 && !invalid && <small>Comisión del revendedor {formatGs(commission)}</small>}</div>
        <div className="row-actions"><button type="button" disabled={locked} onClick={()=>{setCreating(false);setError('');setNotice('')}}>{cashier?'Mis pedidos':'Volver'}</button>
      <button className="primary-button" disabled={busy || incomplete}>{busy?'Guardando…':pending?'Recuperar pedido':'Guardar pedido'}</button></div></footer></section>
    </form> : <section>
      <div className="web-heading"><h2>{cashier?'Mis pedidos de reventa':'Retiros del equipo'}</h2><div className="row-actions">
        {!cashier && <button className="primary-button" onClick={()=>start(false)}>Crear pedido</button>}
        <button className={cashier?'primary-button':'secondary-button'} onClick={()=>start(true)}>Venta de revendedor</button>
      </div></div>
      <label>Buscar pedido<input type="search" placeholder="Número, nombre o celular" value={search} onChange={e=>{setOffset(0);setSearch(e.target.value)}}/></label>
      {loading ? <p>Cargando retiros…</p> : !orders.length ? <p>Sin retiros para esta búsqueda.</p> :
      <div className="web-table"><table><thead><tr>{['Pedido','Creado','Cliente','Celular','Total','Estado'].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{orders.map(o=><tr key={o.sale_number}><td><details><summary>{saleCode(o)}</summary><strong>{o.customer}</strong><small>{o.phone}</small><small>{formatGs(o.total)} · {saleStatusLabel(o.status)}</small>
          <button type="button" onClick={async()=>{try {await navigator.clipboard.writeText(saleCode(o));setNotice('Número copiado.')} catch {setNotice(saleCode(o))}}}>Copiar número</button>
          {o.reseller && <small>Revendedor · {o.reseller}</small>}
          {!cashier && o.status==='confirmed' && <BillingButton number={o.sale_number} label="Datos de facturación"/>}
          {canCharge && ['confirmed','preparing'].includes(o.status) && <Link to={'/admin/caja?pedido='+o.sale_number}>Abrir en Caja</Link>}</details></td><td>{formatDateTimePy(o.created_at)}</td><td>{o.customer}</td><td>{o.phone}</td><td>{formatGs(o.total)}</td><td>{saleStatusLabel(o.status)}</td></tr>)}</tbody></table></div>}
      {(offset>0 || orders.length===50) && <div className="row-actions"><button disabled={!offset || loading} onClick={()=>setOffset(n=>n-50)}>Anterior</button><button disabled={orders.length<50 || loading} onClick={()=>setOffset(n=>n+50)}>Siguiente</button></div>}
    </section>}
  </main>
}
