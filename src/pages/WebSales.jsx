import {dayLabel, range} from '../logistics/model'
import '../styles/order-flows.css'
function DispatchInfo({o}){
 if(!o.operation_date)return null
 return <div className="cz-order-info"><strong>{dayLabel(o.operation_date)} {(o.departure || o.fulfillment_type==='delivery') && range(o)}</strong>
 {o.fulfillment_type!=='pickup'&&<><span>{o.recipient||o.customer} · {o.driver?o.driver+' · Ruta '+o.route_code:o.fulfillment_type==='shipping'?'Encomienda':'Sin asignar'}</span>
 <span>{o.confirmed?'Coordinado con '+(o.recipient||o.customer)+' por '+o.operator+' · '+formatDateTimePy(o.confirmed)+' · '+o.via:o.sent?'Avisado · Esperando respuesta':'Falta coordinar'}</span></>}</div>
}
import { BillingButton } from '../components/Billing'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SaleForm } from './admin/SaleForm'
import { webOrderOptions, submitWebOrder } from '../lib/webOrders'
import { signOut } from '../lib/roles'
import { formatGs } from '../lib/utils'
import { saleCode } from '../lib/businessOperations'
import { customerWhatsApp } from '../lib/operationDates'
import { formatDateTimePy } from '../lib/dateUtils'
import { saleStatusLabel } from '../lib/salesConstants'
import './webSales.css'

const deliveryLabels = { pickup: 'Retiro en el local', shipping: 'Encomienda', delivery: 'Delivery' }
const collectible = order => order.fulfillment_type === 'pickup' && ['confirmed', 'preparing'].includes(order.status)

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
  const [initialType,setInitialType] = useState(cashier || params.get('reventa')==='1' ? 'reseller' : 'direct')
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

  useEffect(() => {
    if (creating) return
    let active = true
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const data = await webOrderOptions('orders', { term: search.trim(), offset })
        if (active) setOrders(data)
      } catch {
        if (active) { setOrders([]); setError('No se pudieron cargar los pedidos.') }
      } finally { if (active) setLoading(false) }
    },180)
    return () => { active=false; clearTimeout(timer) }
  },[search,offset,refresh,creating])

  useEffect(()=>{
    const update=()=>{if(!document.hidden&&!creating)setRefresh(n=>n+1)}
    const timer=setInterval(update,45000)
    window.addEventListener('focus',update)
    return ()=>{window.removeEventListener('focus',update);clearInterval(timer)}
  },[creating])
  function start(isResale) {
    setInitialType(isResale ? 'reseller' : 'direct')
    setError(''); setNotice(''); setSaved(null); setCreating(true)
    window.scrollTo(0,0)
  }

  async function save(payload, reseller, total) {
    if (sending.current) return
    const request = pending || {
      p_request: crypto.randomUUID(), p_payload: payload, total,
      seller: reseller ? { name: reseller.full_name, code: reseller.reseller_code } : null,
    }
    sessionStorage.setItem(key, JSON.stringify(request))
    sending.current=true; setBusy(true); setError('')
    try {
      const number = await submitWebOrder(request)
      const data = request.p_payload
      setSaved({
        sale_number: number, phone: data?.customer_phone ?? request.p_phone, name: data?.customer_name ?? request.p_name,
        total: request.total ?? request.p_items.reduce((sum,item) => sum + item.qty * item.price,0),
        seller: request.seller, fulfillment_type: data?.fulfillment_type || 'pickup', status: data?.status || 'confirmed',
      })
      sessionStorage.removeItem(key)
      setPending(null); setCreating(false); setOffset(0); setSearch(''); setNotice(''); setRefresh(n=>n+1)
      window.scrollTo(0,0)
    } catch (err) {
      if (err.rejected) {
        sessionStorage.removeItem(key)
        setPending(null)
        if (!pending) throw err
        setError(err.message)
      } else {
        setPending(request)
        setError('No pudimos confirmar el guardado. Recuperá el mismo pedido para evitar duplicados.')
      }
    } finally { sending.current=false; setBusy(false) }
  }

  const share = saved && saved.status !== 'cancelled' && customerWhatsApp(saved.phone)
  const message = saved && ('Tu pedido '+saleCode(saved)+' de Camaraza Store · '+deliveryLabels[saved.fulfillment_type]+
    (collectible(saved) ? '. En Caja podés indicar este número o tu celular.' : '.'))
  return <main className={'web-desk cam-workspace' + (creating ? ' web-creating' : '')}>
    <header><div><small>{profile.full_name}</small><h1>Ventas web</h1></div>
      <div className="row-actions">{canCharge && !busy && <Link to="/admin/caja">Volver a Caja</Link>}
      {profile.role==='admin' && <Link to="/admin">Administración</Link>}
      <button disabled={busy} onClick={async()=>{try { await signOut();window.location.assign('/login') } catch {setError('No se pudo cerrar la sesión.')}}}>Cerrar sesión</button></div></header>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {saved && !creating && <section className="web-confirmation" role="status"><h2>{saleCode(saved)}</h2><p>{saved.name} · {saved.phone}</p><p><strong>{formatGs(saved.total)}</strong> · {deliveryLabels[saved.fulfillment_type]} · {collectible(saved) ? 'Pendiente de cobro en Caja' : saleStatusLabel(saved.status)}</p>
      {saved.seller && <p>Revendedor · {saved.seller.name} · {saved.seller.code}</p>}
      <div className="row-actions">
      {canCharge && collectible(saved) && <Link className="primary-button" to={'/admin/caja?pedido='+saved.sale_number}>Cobrar en Caja</Link>}
      <button onClick={async()=>{try {await navigator.clipboard.writeText(saleCode(saved));setNotice('Número copiado.')} catch {setNotice(saleCode(saved))}}}>Copiar número</button>
      {share && <a href={share+'?text='+encodeURIComponent(message)} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>}</div></section>}
    {pending ? <section>
      <h2>Pedido por confirmar</h2>
      <p>{pending.p_payload?.customer_name ?? pending.p_name} · {pending.p_payload?.customer_phone ?? pending.p_phone}</p>
      {pending.seller && <p>Revendedor · {pending.seller.name}</p>}
      <button type="button" className="primary-button" disabled={busy} onClick={() => save()}>{busy ? 'Consultando…' : 'Recuperar pedido'}</button>
    </section> : creating ? <div className="cz-admin web-order">
      <SaleForm desk={{ initialType, save, cancel: () => {
        setCreating(false); setError(''); setNotice(''); window.scrollTo(0,0)
      } }} />
    </div> : <section>
      <div className="web-heading"><h2>{cashier?'Mis pedidos':'Pedidos del equipo'}</h2><div className="row-actions">
        <button className="primary-button" onClick={()=>start(cashier)}>Crear pedido</button>
        {!cashier && <button className="secondary-button" onClick={()=>start(true)}>Venta de revendedor</button>}
      </div></div>
      <label>Buscar pedido<input type="search" placeholder="Número, nombre o celular" value={search} onChange={e=>{setOffset(0);setSearch(e.target.value)}}/></label>
      {loading&&!orders.length ? <p>Cargando pedidos…</p> : !orders.length ? <p>Sin pedidos para esta búsqueda.</p> :
      <div className="web-table"><table><thead><tr>{['Pedido','Creado','Cliente','Celular','Total','Entrega','Estado'].map(label=><th key={label}>{label}</th>)}</tr></thead>
      <tbody>{orders.map(o=><tr key={o.sale_number}><td><details><summary>{saleCode(o)}</summary><strong>{o.customer}</strong><small>{o.phone}</small><small>{formatGs(o.total)} · {saleStatusLabel(o.status)}</small>
          <button type="button" onClick={async()=>{try {await navigator.clipboard.writeText(saleCode(o));setNotice('Número copiado.')} catch {setNotice(saleCode(o))}}}>Copiar número</button>
          <DispatchInfo o={o}/>{o.reseller && <small>Revendedor · {o.reseller}</small>}
          {!cashier && o.status==='confirmed' && <BillingButton number={o.sale_number} label="Datos de facturación"/>}
          {canCharge && collectible(o) && <Link to={'/admin/caja?pedido='+o.sale_number}>Abrir en Caja</Link>}</details></td><td>{formatDateTimePy(o.created_at)}</td><td>{o.customer}</td><td>{o.phone}</td><td>{formatGs(o.total)}</td><td>{deliveryLabels[o.fulfillment_type]}<DispatchInfo o={o}/></td><td>{saleStatusLabel(o.status)}</td></tr>)}</tbody></table></div>}
      {(offset>0 || orders.length===50) && <div className="row-actions"><button disabled={!offset || loading} onClick={()=>setOffset(n=>n-50)}>Anterior</button><button disabled={orders.length<50 || loading} onClick={()=>setOffset(n=>n+50)}>Siguiente</button></div>}
    </section>}
  </main>
}
