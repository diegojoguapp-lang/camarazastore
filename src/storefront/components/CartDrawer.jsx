import { Store, Truck, Package, ArrowLeft, Undo2 } from 'lucide-react'
import { prepareRequest, rememberRequest } from '../tracking'
import { Minus, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatGs, getDisplayImageUrl, imageFallback } from '../../lib/utils'
import { getStoredCustomer, getStorefrontWhatsapp, saveStoredCustomer, validateRetailCart } from '../../lib/storefrontApi'
import { buildStoreOrderMessage, buildWhatsappUrl } from '../whatsapp'

function cleanPhone(value) {
  return String(value || '').replace(/[^\d+\s()-]/g, '').slice(0, 24)
}

export function CartDrawer({ cart, setCart, open, onClose, onTrack }) {
  const stored = getStoredCustomer()
  const [customer, setCustomer] = useState({ ...stored, phone: '', note: '', fulfillment:'pickup' })
  const [preview,review]=useState(null)
  const [removed,undo]=useState(null)
  const pickup=customer.fulfillment==='pickup'
  const [message, setMessage] = useState('')
  const [checking, setChecking] = useState(false)
  const total = cart.reduce((sum, item) => sum + Number(item.retail_price || 0) * item.quantity, 0)

  useEffect(() => {
    if (!open) {review(null);undo(null);return undefined}
    const close = (event) => event.key === 'Escape' && !checking && onClose()
    document.addEventListener('keydown', close)
    document.body.classList.add('sf-no-scroll')
    return () => { document.removeEventListener('keydown', close); document.body.classList.remove('sf-no-scroll') }
  }, [onClose, open, checking])

  const setQuantity = (id, requested) => {
    setMessage('')
    setCart((items) => items.map((item) => {
      if (item.id !== id) return item
      const maximum = item.track_inventory === false ? 99 : Math.max(1, item.available_stock_quantity)
      return { ...item, quantity: Math.min(maximum, Math.max(1, Math.floor(Number(requested) || 1))) }
    }))
  }

  const buy = async () => {
    if (!customer.name.trim()) {
      setMessage('Escribí tu nombre para continuar.')
      return
    }
    if (!pickup&&!customer.city.trim()) {setMessage('Escribí la ciudad de entrega.');return}
    if (!/^[0-9]{8,15}$/.test(customer.phone.replace(/\D/g,''))) {
      setMessage('Ingresá un celular válido con el prefijo.')
      return
    }
    if(checking)return
    setChecking(true)
    setMessage('')
    try {
      const checked = await validateRetailCart(cart)
      const oldById = new Map(cart.map((item) => [item.id, item]))
      const unavailable = checked.filter((item) => item.is_available !== true && !(/stock insuficiente/i.test(item.issue || '') && Number(item.available_stock_quantity || 0) > 0))
      if (unavailable.length) {
        review(null)
        const blockedIds = new Set(unavailable.map((item) => item.id))
        setCart((items) => items.filter((item) => !blockedIds.has(item.id)))
        setMessage(`${unavailable[0].name || 'Un producto'} ya no está disponible y fue retirado del carrito.`)
        return
      }
      const adjusted = checked.map((current) => {
        const previous = oldById.get(current.id)
        const quantity = current.track_inventory === false ? previous.quantity : Math.min(previous.quantity, current.available_stock_quantity)
        return { ...previous, ...current, quantity }
      }).filter((item) => item.quantity > 0)
      const stockChanged = adjusted.find((item) => item.quantity !== oldById.get(item.id)?.quantity)
      const priceChanged = adjusted.find((item) => Number(item.retail_price) !== Number(oldById.get(item.id)?.retail_price))
      const slugChanged = adjusted.find((item) => item.slug && item.slug !== oldById.get(item.id)?.slug)
      setCart(adjusted)
      if(stockChanged||priceChanged||slugChanged)review(null)
      if (stockChanged) {
        setMessage(`El stock de ${stockChanged.name} cambió. Ajustamos la cantidad disponible. Revisá el carrito.`)
        return
      }
      if (priceChanged) {
        setMessage(`El precio de ${priceChanged.name} cambió de ${formatGs(oldById.get(priceChanged.id).retail_price)} a ${formatGs(priceChanged.retail_price)}. Revisá el total.`)
        return
      }
      if (slugChanged) {
        setMessage(`Actualizamos el enlace de ${slugChanged.name}. Revisá el carrito antes de continuar.`)
        return
      }
      const phone = await getStorefrontWhatsapp()
      if (!phone) throw new Error('No hay WhatsApp comercial configurado.')
      saveStoredCustomer(customer)
      const request=preview?.request||await prepareRequest(adjusted,customer)
      const text=buildStoreOrderMessage(adjusted,customer,request.reference)
      if(preview&&preview.text===text&&preview.phone===phone){
        rememberRequest(preview.request)
        onTrack(preview.request.key)
        review(null)
        onClose()
        window.location.assign(buildWhatsappUrl(phone,text))
      }else review({phone,text,request})
    } catch (error) {
      setMessage(error.message || 'No se pudo verificar el pedido. Intentá nuevamente.')
    } finally {
      setChecking(false)
    }
  }

  if (!open) return null
  return (
    <div className="sf-cart-layer" role="dialog" aria-modal="true" aria-label="Carrito de compras">
      <button className="sf-cart-backdrop" type="button" disabled={checking} onClick={onClose} aria-label="Cerrar carrito" />
      <aside className="sf-cart-panel">
        <header><div><small>{cart.length ? `${cart.length} producto${cart.length === 1 ? '' : 's'}` : 'Sin productos'}</small><h2>Tu carrito</h2></div><button type="button" disabled={checking} onClick={onClose} aria-label="Cerrar"><X size={22} /></button></header>
        {message && <div className="sf-notice is-warning" role="status">{message}</div>}
        {preview?<><div className="sf-preview"><button disabled={checking} className="sf-return" onClick={()=>{review(null);setMessage('')}}><ArrowLeft size={16}/>Modificar mi pedido</button><h3>Mensaje de WhatsApp</h3><p>{preview.text.split('\nConsulta web:')[0]}</p><small>Se adjuntan los códigos del pedido para identificar tus productos. Enviá el mensaje completo en WhatsApp.</small></div>
          <footer><button type="button" className="sf-whatsapp-button" disabled={checking} onClick={buy}>{checking?'Verificando…':'Abrir WhatsApp'}</button></footer></>:<>
        {removed&&<button disabled={checking} className="sf-return" onClick={()=>{setCart(rows=>rows.some(r=>r.id===removed.id)?rows:[...rows,removed]);undo(null)}}><Undo2 size={16}/>Deshacer eliminación</button>}
        {!cart.length ? <div className="sf-cart-empty"><strong>Tu carrito está vacío</strong><p>Explorá los productos y agregá los que te interesen.</p><button type="button" disabled={checking} onClick={onClose}>Seguir comprando</button></div> : <>
          <fieldset disabled={checking} className="sf-order-body"><div className="sf-cart-list">
            {cart.map((item) => <article className="sf-cart-item" key={item.id}>
              <img src={getDisplayImageUrl(item.main_image_url, { width: 160, height: 160, resize: 'contain' })} alt="" width="80" height="80" loading="lazy" decoding="async" onError={imageFallback} />
              <div className="sf-cart-item-info"><strong>{item.name}</strong><span>{formatGs(item.retail_price)} c/u</span><b>Subtotal: {formatGs(item.retail_price * item.quantity)}</b></div>
              <div className="sf-cart-controls">
                <button type="button" aria-label="Disminuir cantidad" onClick={() => setQuantity(item.id, item.quantity - 1)}><Minus size={16} /></button>
                <span>{item.quantity}</span>
                <button type="button" aria-label="Aumentar cantidad" onClick={() => setQuantity(item.id, item.quantity + 1)}><Plus size={16} /></button>
                <button className="is-delete" type="button" aria-label={`Eliminar ${item.name}`} onClick={() => {undo(item);setCart((items) => items.filter((row) => row.id !== item.id))}}><Trash2 size={17} /></button>
              </div>
            </article>)}
          </div>
          <section className="sf-customer-fields">
            <button type="button" className="sf-return" onClick={onClose}><Plus size={16}/>Seguir comprando</button>
            <h3>¿Cómo querés recibir tu pedido?</h3>
            <div className="sf-delivery">{[['pickup','Retiro',Store],['delivery','Delivery',Truck],['shipping','Encomienda',Package]].map(([id,title,Icon])=><button key={id} aria-pressed={customer.fulfillment===id} type="button" onClick={()=>{setCustomer({...customer,fulfillment:id});setMessage('')}}><Icon size={22}/>{title}</button>)}</div>
            <small>{pickup?'Retirá en el local y pagá en Caja.':'Coordinamos el costo del envío por WhatsApp.'}</small>
            <h3>Tus datos</h3>
            <label>Nombre y apellido<input value={customer.name} maxLength="80" autoComplete="name" onChange={(event) => setCustomer((value) => ({ ...value, name: event.target.value }))} /></label>
            <label>Celular<input value={customer.phone} inputMode="tel" autoComplete="tel" onChange={(event) => setCustomer((value) => ({ ...value, phone: cleanPhone(event.target.value) }))} /></label>{!pickup&&<label>Ciudad / zona<input value={customer.city} maxLength="80" onChange={(event) => setCustomer((value) => ({ ...value, city: event.target.value }))} /></label>}
            <details><summary>Nota para el vendedor (opcional)</summary><textarea aria-label="Nota" rows="2" maxLength="300" value={customer.note} onChange={(event) => setCustomer((value) => ({ ...value, note: event.target.value }))} /></details>
          </section></fieldset>
          <footer>
            <p><span>{pickup?'Retiro en el local':'Envío'}</span><strong>{pickup?'Sin costo':'A coordinar'}</strong></p>
            <p className="sf-cart-total"><span>{pickup?'Total':'Productos'} · {cart.reduce((sum,item)=>sum+item.quantity,0)} un.</span><strong>{formatGs(total)}</strong></p>
            <button className="sf-whatsapp-button" type="button" disabled={checking} onClick={buy}>{checking ? 'Verificando pedido...' : 'Pedir por WhatsApp'}</button>
            <button className="sf-text-button" type="button" disabled={checking} onClick={() => {if(window.confirm("¿Vaciar el carrito?")){undo(null);setCart([])}}}>Vaciar carrito</button>
          </footer>
        </>}</>}
      </aside>
    </div>
  )
}
