import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, ChevronRight, LogOut, Minus, Plus, ReceiptText, Search, ShoppingBag, Store, Trash2, X } from 'lucide-react'
import { CamarazaWordmark } from '../components/ResellerPublicLayout'
import { supabase } from '../lib/supabase'
import { callStore, useResource } from '../lib/storefront'
import { signOut } from '../lib/roles'
import { contactLink } from '../lib/resellerContact'
import { matchesWords } from '../lib/recordSearch'
import { saleCode } from '../lib/businessOperations'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import '../styles/trade.css'

const minimum = 1000000
const stockLimit = product => Math.min(9999, product.available ?? 9999)
const units = count => count === 1 ? '1 unidad' : count + ' unidades'
const totalFor = lines => lines.reduce((sum, item) => sum + item.price * item.qty, 0)
const loadDescription = id => callStore('trade_product_description', {p_product_id: id})

function readCart(key) {
  try {
    const data = JSON.parse(sessionStorage.getItem(key))
    if (Array.isArray(data?.items) && data.items.every(line => line?.id && Number.isInteger(line.qty) && line.qty > 0 && Number.isFinite(line.price))) return data
  } catch { /* The cart can still be used when storage is disabled. */ }
  return {items: []}
}

function Quantity({product, qty, change}) {
  if (!qty) return <button type="button" className="tr-add" disabled={!stockLimit(product)}
    onClick={() => change(product, 1)} aria-label={'Agregar ' + product.name}>
    {stockLimit(product) ? <><Plus size={18}/> Agregar</> : 'Agotado'}
  </button>
  return <div className="tr-step" role="group" aria-label={'Cantidad de ' + product.name}>
    <button type="button" aria-label={(qty === 1 ? 'Quitar ' : 'Restar una unidad de ') + product.name} onClick={() => change(product, qty - 1)}>
      {qty === 1 ? <Trash2 size={17}/> : <Minus size={18}/>}
    </button>
    <output>{qty}</output>
    <button type="button" aria-label={'Sumar una unidad de ' + product.name} disabled={qty >= stockLimit(product)} onClick={() => change(product, qty + 1)}><Plus size={18}/></button>
  </div>
}

function TradeDialog({title, close, children, photo = false}) {
  const dialog = useRef(null)
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={dialog} className={'tr-dialog' + (photo ? ' tr-zoom' : '')} aria-labelledby="tr-title"
    onCancel={event => {event.preventDefault(); close()}} onClick={event => {if (event.target === dialog.current) close()}}>
    <div className="tr-sheet">
      <header><h2 id="tr-title">{title}</h2><button type="button" aria-label="Cerrar" onClick={close}><X size={22}/></button></header>
      {children}
    </div>
  </dialog>
}

function TradeDetail({product, close}) {
  const {data, error, reload} = useResource(loadDescription, product.id)
  return <TradeDialog photo title={product.name} close={close}>
    <img alt={product.name} src={product.main_image_url || '/placeholder.svg'} onError={imageFallback}/>
    <section className="tr-description">
      <div><span>Precio mayorista por unidad</span><strong>{formatGs(product.price)}</strong></div>
      <h3>Descripción</h3>
      {error ? <p role="alert">No se pudo cargar la descripción. <button type="button" onClick={reload}>Reintentar</button></p> :
        data === undefined ? <p role="status">Cargando descripción…</p> :
        <p>{data || 'Este producto todavía no tiene descripción.'}</p>}
    </section>
  </TradeDialog>
}

function Minimum({total}) {
  const remaining = minimum - total
  return <div className="trade-minimum">
    <div><span>Compra mínima <strong>{formatGs(minimum)}</strong></span>
      {total > 0 && <b>{remaining > 0 ? 'Faltan ' + formatGs(remaining) : <><Check size={17}/> Mínimo alcanzado</>}</b>}
    </div>
    {total > 0 && <progress value={Math.min(total, minimum)} max={minimum} aria-label="Avance de la compra mínima"/>}
  </div>
}

function CartLine({item, change}) {
  return <li className="tr-line">
    <img alt="" src={getDisplayImageUrl(item.main_image_url, {width:160,height:160,resize:'contain'})} onError={imageFallback}/>
    <div><h3>{item.name}</h3><small>{formatGs(item.price)} por unidad</small>
      <div className="tr-line-info">
        {change ? <Quantity product={item} qty={item.qty} change={change}/> : <span>{units(item.qty)}</span>}
        <b>{formatGs(item.price * item.qty)}</b>
      </div>
    </div>
    {change && <button type="button" className="tr-remove" aria-label={'Eliminar ' + item.name} onClick={() => change(item,0)}><X size={17}/></button>}
  </li>
}

export function TradeCatalog({profile, preview = false}) {
  const navigate = useNavigate()
  const demo = preview || profile?.role === 'admin'
  const key = 'camaraza.trade.' + (demo ? 'preview' : profile.id)
  const [cart,setCart] = useState(() => readCart(key))
  const [rows,setRows] = useState([])
  const [query,setQuery] = useState('')
  const [order,setOrder] = useState('default')
  const [status,setStatus] = useState('loading')
  const [revision,setRevision] = useState(0)
  const [panel,setPanel] = useState(cart.pending ? 'confirm' : '')
  const [detail,setDetail] = useState(null)
  const [phone,setPhone] = useState(cart.pending?.p_phone || profile?.phone || '')
  const [saved,setSaved] = useState(cart.lastOrder || null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const sending = useRef(false)
  const {items, pending} = cart
  const total = totalFor(items)
  const count = items.reduce((sum,item) => sum + item.qty,0)
  const canOrder = total >= minimum && status === 'ready' && !demo && !pending

  useEffect(() => {
    try { sessionStorage.setItem(key,JSON.stringify({...cart,lastOrder:saved})) } catch { /* Keep the in-memory cart. */ }
  }, [cart,key,saved])

  useEffect(() => {
    let active = true
    setStatus('loading')
    async function load() {
      try {
        const {data,error} = await supabase.rpc('trade_catalog')
        if (error) throw error
        if (!active) return
        const products = data || []
        setRows(products)
        setStatus('ready')
        const indexed = new Map(products.map(p => [p.id,p]))
        setCart(previous => {
          if (previous.pending || !previous.items.length) return previous
          const checked = []
          let changed = false
          for (const old of previous.items) {
            const product = indexed.get(old.id)
            const qty = product ? Math.min(stockLimit(product),old.qty) : 0
            if (!qty || qty !== old.qty || product.price !== old.price) changed = true
            if (qty > 0) checked.push({...product,qty})
          }
          return {items:checked,changed:previous.changed || changed}
        })
      } catch { if (active) setStatus('error') }
    }
    load()
    return () => {active = false}
  }, [revision])

  const filtered = rows.filter(p => matchesWords(p.name,query))
  filtered.sort((a,b) => Number(!stockLimit(a))-Number(!stockLimit(b)) ||
    (order === 'low' ? a.price-b.price : order === 'high' ? b.price-a.price : 0))
  const quantities = new Map(items.map(item => [item.id,item.qty]))

  function change(product,qty) {
    if (pending || busy) { setPanel('confirm'); return }
    if (qty > stockLimit(product) || qty < 0) return
    if (items.length >= 100 && !quantities.has(product.id)) {
      setNotice('Podés agregar hasta 100 productos distintos por pedido.')
      return
    }
    setError('')
    setNotice('')
    setCart(previous => {
      const next = previous.items.filter(line => line.id !== product.id || qty > 0)
      const index = next.findIndex(line => line.id === product.id)
      if (index >= 0) next[index] = {...product,qty}
      else if (qty) next.push({...product,qty})
      return {items:next}
    })
  }

  function openCart() { setPanel(pending ? 'confirm' : 'cart') }
  function closeCart() { if (!busy) setPanel('') }
  function reload() { setRevision(value => value+1) }
  async function submit(event) {
    event.preventDefault()
    if (panel !== 'confirm' || demo || sending.current || (!canOrder && !pending)) return
    if (!pending && (!/^[+0-9() .-]+$/.test(phone) || !/^(09\d{8}|[1-9]\d{7,14})$/.test(phone.replace(/\D/g,'').replace(/^00/,'')))) {
      setError('Ingresá un celular válido. Por ejemplo, 0981 000 000.')
      return
    }
    const request = pending || {
      p_request:crypto.randomUUID(), p_phone:phone.trim(),
      p_items:items.map(({id,qty,price}) => ({id,qty,price}))
    }
    const waiting = {items,pending:request,lastOrder:saved}
    try {
      sessionStorage.setItem(key,JSON.stringify(waiting))
    } catch {
      setError('El navegador no permite guardar el pedido. Activá el almacenamiento del sitio y volvé a intentar.')
      return
    }
    sending.current = true
    setBusy(true)
    setError('')
    try {
      setCart(waiting)
      const {data,error} = await supabase.rpc('trade_create_pickup',request)
      if (error && /^[A-Z0-9]{5}$/.test(error.code || '')) {
        setError(error.code === 'P0001' ? error.message : 'Revisá los datos del pedido y volvé a intentar.')
        setCart({items})
        setPanel('cart')
        reload()
        return
      }
      if (error || !data) throw new Error()
      setSaved({code:saleCode({sale_number:data}), total, count})
      setCart({items:[]})
      setPanel('saved')
      reload()
    } catch {
      setError('No pudimos verificar el pedido. Revisá tu conexión y tocá «Verificar pedido» para consultar el mismo pedido.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const whatsapp = saved && contactLink('Hola, quiero coordinar el retiro del pedido mayorista ' + saved.code + ' por ' + formatGs(saved.total) + '.')
  return <div className="trade cam-workspace">
    <header className="tr-mast"><div className="tr-wrap">
      <Link to={preview ? '/admin/productos' : '/'} aria-label={preview ? 'Volver a Productos' : 'Inicio'}><CamarazaWordmark/></Link>
      <nav>{profile?.role === 'reseller' && <Link to="/panel/ventas"><ReceiptText size={17}/>Mis ventas</Link>}
        {preview ? <Link to="/admin/productos">Volver a Productos</Link> : <button onClick={async()=>{await signOut();navigate('/login',{replace:true})}}><LogOut size={17}/>Salir</button>}
      </nav>
    </div></header>
    <main className="tr-wrap tr-content">
      <div className="tr-heading"><div><h1>Catálogo mayorista</h1><p><Store size={17}/> Retiro y pago en el local</p></div>
        <button className="tr-primary tr-cart" aria-label={'Mi carrito, ' + units(count)} onClick={openCart}><ShoppingBag size={20}/>Mi carrito <span>{count}</span></button>
      </div>
      <Minimum total={total}/>
      {demo && <p className="tr-note">Vista previa de administración. Podés probar el carrito.</p>}
      {(cart.changed || notice) && <p role="status" className="tr-note">{notice || 'Actualizamos el carrito con los precios y las cantidades disponibles. Revisá los cambios.'}</p>}
      {pending && <button className="tr-primary" onClick={openCart}>Verificar pedido pendiente</button>}
      {saved && !pending && <button className="tr-last" onClick={()=>setPanel('saved')}>
        <ReceiptText size={18}/> Ver último pedido · {saved.code} <ArrowRight size={16}/>
      </button>}
      <div className="tr-tools">
        <label><Search size={20}/><input type="search" placeholder="Buscar productos" aria-label="Buscar productos" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <label><select aria-label="Ordenar productos" value={order} onChange={event => setOrder(event.target.value)}>
          <option value="default">Recomendados</option><option value="low">Menor precio</option><option value="high">Mayor precio</option>
        </select><ChevronDown size={18}/></label>
      </div>
      {status === 'loading' ? <p role="status">Cargando productos…</p> : status === 'error' ?
        <p role="alert">No se pudo cargar el catálogo. <button onClick={reload}>Reintentar</button></p> :
        filtered.length === 0 ? <div className="tr-empty">{query ? <><p>No encontramos ese producto.</p><button onClick={() => setQuery('')}>Ver todos</button></> : 'Todavía no hay productos publicados para mayoristas.'}</div> :
        <section className="tr-products" aria-label="Productos mayoristas">{filtered.map(product =>
          <article className="tr-product" key={product.id}>
            <button className="tr-photo" aria-haspopup="dialog" aria-label={'Ver foto y descripción de ' + product.name} onClick={() => setDetail(product)}>
              <img src={getDisplayImageUrl(product.main_image_url,{width:680,height:600,resize:'contain'})} onError={imageFallback} loading="lazy" alt={product.name}/>
            </button>
            <div className="tr-info">
              <h2>{product.name}</h2>
              <small>{product.available == null ? 'Disponible' : product.available === 1 ? 'Última unidad' : product.available > 0 ? product.available + ' disponibles' : 'Sin stock'}</small>
              <button type="button" className="tr-details" aria-haspopup="dialog" aria-label={'Ver descripción de ' + product.name} onClick={() => setDetail(product)}>
                Ver descripción <ChevronRight size={16} aria-hidden="true"/>
              </button>
              <strong>{formatGs(product.price)}</strong>
              <Quantity product={product} qty={quantities.get(product.id)} change={change}/>
            </div>
          </article>)}</section>}
      {count > 0 && <div className="tr-dock"><button className="tr-primary" onClick={openCart}>
        <ShoppingBag size={20}/> <span>Ver carrito · {count}</span> <b>{formatGs(total)}</b><ArrowRight size={18}/>
      </button></div>}
    </main>
    {detail && <TradeDetail product={detail} close={() => setDetail(null)}/>}
    {panel && <TradeDialog key={panel} title={panel==='saved' ? 'Pedido registrado' : panel==='confirm' ? 'Confirmar retiro' : 'Mi carrito'} close={closeCart}>
      {panel==='saved' ? <div className="tr-done">
        <CheckCircle2 size={42}/><strong>{saved.code}</strong><p>{units(saved.count)} · {formatGs(saved.total)}</p>
        <p>Mostrá este número en Caja para pagar y retirar tu pedido.</p>
        {whatsapp && <a className="tr-primary" href={whatsapp} target="_blank" rel="noreferrer">Coordinar por WhatsApp</a>}
        <button className="tr-secondary" onClick={closeCart}>Volver al catálogo</button>
      </div> : <form onSubmit={submit}>
        <div className="tr-review">
          {panel === 'confirm' && <div className="tr-contact"><h3>{profile.full_name}</h3>
            <label>Celular para el retiro<input type="tel" required maxLength={32} autoComplete="tel" value={phone} disabled={busy || !!pending} onChange={event=>setPhone(event.target.value)} placeholder="0981 000 000"/></label>
            <p>Al confirmar se reservan los productos. Pagás al retirar en el local.</p>
          </div>}
          {cart.changed && <p className="tr-note">Revisá las cantidades y precios actualizados.</p>}
          {items.length ? <ul>{items.map(item => <CartLine key={item.id} item={item} change={panel==='cart' ? change : null}/>)}</ul> :
            <div className="tr-empty"><ShoppingBag size={36}/><h3>Tu carrito está vacío</h3><p>Agregá productos para armar tu pedido.</p></div>}
        </div>
        <footer>
          {error && <p role="alert" className="tr-note">{error}</p>}
          {status === 'error' && !pending && <button type="button" onClick={reload}>Actualizar catálogo</button>}
          {items.length > 0 && <>
            <div className="tr-total"><span>Total · {units(count)}</span><strong>{formatGs(total)}</strong></div>
            {panel === 'cart' && <Minimum total={total}/>}
            {demo ? <p>Vista previa · Solo los clientes pueden confirmar pedidos.</p> : panel === 'cart' ?
              <button type="button" className="tr-primary" disabled={!canOrder} onClick={() => {setError('');setPanel('confirm')}}>Continuar <ArrowRight size={18}/></button> :
              <button type="submit" className="tr-primary" disabled={busy || (!pending && !canOrder)}>{busy ? 'Verificando…' : pending ? 'Verificar pedido' : 'Confirmar pedido'}</button>}
          </>}
          {!pending && <button type="button" className="tr-secondary" disabled={busy} onClick={panel==='cart' ? closeCart : openCart}><ArrowLeft size={16}/>{panel==='cart' ? 'Seguir comprando' : 'Volver al carrito'}</button>}
        </footer>
      </form>}
    </TradeDialog>}
  </div>
}
