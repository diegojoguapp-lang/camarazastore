import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Minus, Plus } from 'lucide-react'
import { ResellerPanelLayout } from '../components/ResellerPanelLayout'
import { getProducts } from '../lib/api'
import { supabase } from '../lib/supabase'
import { businessDate } from '../lib/operationDates'
import { catalogAvailability, resalePrices } from '../lib/resellerCatalog'
import { contactLink } from '../lib/resellerContact'
import { atLeast, cityLabel, compact, dayLabel, deliverySlotAvailable, mapsUrl, money, service, slotTimes, total } from './model'
import { External, Feedback, Money, Photo, useBoard } from './ui'

import {City, useOptions, findZone, Schedule, Pickup, Invoice, Recipient} from './DispatchFields'
import {ShareRequest, requestText} from './Proposals'

const titles=['¿Cómo se entrega?', '¿Qué vas a vender?', 'Datos del cliente', '¿Cómo va a pagar?', 'Revisá tu pedido']
const next=['Elegir productos','Datos del cliente','Forma de pago','Revisar pedido','Enviar venta y esperar confirmación por WhatsApp']
function newItem(p, own) {
  const { base, suggested } = resalePrices(p)
  return {
    product_id: p.id,
    name: p.name,
    img: p.main_image_url,
    base,
    price: own >= base ? Number(own) : suggested || base,
    quantity: 1,
    stock: p.track_inventory === false ? null : p.available_stock_quantity,
  }
}
export function DeliveryOrder() {
  const { slug } = useParams()
  const {own,revision,consultation}=useLocation().state||{}
  const opts=useOptions()
  const [draft,bind]=useState('')
  const [resumed,resume]=useState(false)
  const patch=v=>{set(prev=>({...prev,...v}));warn('')}
  const b = useBoard()
  const [products, setProducts] = useState(null)
  const [search, setSearch] = useState('')
  const [items, setItems] = useState([])
  const [step, setStep] = useState(0)
  const [problem, warn] = useState('')
  const [saved, setSaved] = useState(null)
  const [saving, setSaving] = useState(false)
  const key = useRef(null)
  const [f, set] = useState({
    name: '',contact:'',personal:false,invoice:'',payer:'',
    phone: '',
    recipient: '',
    service: 'delivery',
    day: businessDate(),
    city: '',
    district: '',
    map: '',
    reference: '',
    slot: '',
    method: 'cash',
    transfer: '',
    tender: '',
    carrier: '',
    document: '',
    note: '',
    start: '',
    end: '',
  })
  const change = (k, v) => {
    set((prev) => ({ ...prev, [k]: v }))
    warn('')
  }
  const field = (k, title, attrs = {}) => (
    <label>
      {title}
      <input value={f[k]} onChange={(e) => change(k, e.target.value)} {...attrs} />
    </label>
  )
  useEffect(() => {
    let active = true
    Promise.all([getProducts(),supabase.auth.getSession()])
      .then(([rows,{data:{session}}]) => {
        if (!active) return
        const allowed = rows.filter((p) => catalogAvailability(p).state === 'available' && resalePrices(p).base)
        setProducts(allowed)
        if(!session?.user?.id) return
        const storage='cam-order:'+session.user.id+':'+(revision?.id||consultation?.ref||slug||'new')
        let old
        try{old=JSON.parse(sessionStorage.getItem(storage))}catch{old=null}
        if(old&&old.f.revision!==revision?.updated) old=null
        const initial=old?.f||revision?.payload||(consultation&&{name:consultation.customer||'',phone:consultation.contact||'',shopRef:consultation.ref})
        key.current=revision?.id||old?.key||crypto.randomUUID()
        if(initial){
          const lines=old?.items||revision?.payload.items||consultation?.lines||[]
          const resolved=lines.map(i=>{
            const product=allowed.find(p=>p.id===(i.product_id||i.id))
            if(!product)return null
            return {...newItem(product),price:i.price,quantity:i.quantity||i.qty}
          }).filter(Boolean)
          setItems(resolved)
          set(prev=>({...prev,...initial,items:undefined,tender:initial.tender??'',transfer:initial.transfer??'',revision:revision?.updated}))
          resume(!!old)
          if(lines.length!==resolved.length) warn('Hay productos sin disponibilidad. Revisá el listado antes de continuar.')
        }
        bind(storage)
        const first = !initial && slug && allowed.find((p) => p.slug === slug)
        if (first) setItems([newItem(first, own)])
        else if (!initial && slug) warn('Este producto ya no está disponible. Elegí otro.')
      })
      .catch((e) => {
        if (active) warn(e.message)
      })
    return () => {
      active = false
    }
  }, [slug,own,revision,consultation])
  useEffect(()=>{
   if(!draft||saved)return
   try{sessionStorage.setItem(draft,JSON.stringify({key:key.current,f,items}))}catch{ /* El formulario sigue disponible en memoria. */ }
  },[draft,f,items,saved])
  function edit(id, delta) {
    setItems((list) =>
      list.map((i) => (i.product_id === id ? { ...i, ...delta } : i)).filter((i) => i.quantity),
    )
    warn('')
  }
  const today = b.data ? businessDate(b.data.now) : businessDate()
  const zone = findZone(opts,f.city)
  const delivery = ['delivery', 'express'].includes(f.service)
  const express = f.service === 'express'
  const shipping = f.service === 'shipping'
  const fee = delivery ? Number(zone?.price || 0) : 0
  const due = total(items, (i) => (f.personal?i.base:i.price) * i.quantity) + fee
  const profit = total(items, (i) => (i.price - i.base) * i.quantity)
  const bank = f.method === 'transfer' ? due : f.method === 'split' ? Number(f.transfer) : 0
  const cash = due - bank
  const times = express ? [f.start, f.end] : slotTimes[f.slot] || []
  const summary = service[f.service] + ' · ' + dayLabel(f.day) + (delivery ? ' · ' + (times.length ? times.join(' a ') : 'Horario por coordinar') : '')
  function goto(n) {
    setStep(n)
    warn('')
    window.scrollTo({ top: 0 })
  }
  function validate(n) {
    if (n === 1 && items.length > 30) return 'Un pedido admite hasta 30 productos diferentes.'
    if (
      n === 1 &&
      (!items.length ||
        items.some((i) => i.price < i.base || i.quantity < 1 || (i.stock != null && i.quantity > i.stock)))
    )
      return 'Agregá productos disponibles y revisá que el precio cubra la base.'
    if (n === 0) {
      if (!f.day || f.day < today) return 'Elegí hoy o una fecha posterior.'
      if (delivery && !zone) return 'Elegí una ciudad habilitada para el delivery.'
      if (f.service === 'delivery' && !deliverySlotAvailable(zone, f.day, f.slot, opts.now || b.data.now))
        return 'Ese horario ya no está disponible. Elegí «Coordinar después» para mantener la fecha.'
      if (express && (zone.days?.[f.day]?.[f.start < '14:00' ? 'am' : 'pm'] === 0 ||
        !atLeast(f.day, f.start, b.data.now, 90) || !f.end || f.end <= f.start))
        return 'Revisá el horario de Express y el cupo disponible.'
    }
    if(n===2&&(f.recipient||f.contact)&&(!f.recipient.trim()||f.contact.replace(/\D/g,'').length<8)) return 'Completá los datos de quien recibe.'
    if(n===3&&(!f.invoice||(bank>0&&f.payer.trim().length<2)))return 'Completá la forma de pago y los datos de factura.'
    if (n === 2) {
      if (f.name.trim().length < 3 || !/^\d{8,15}$/.test(f.phone.replace(/\D/g, '')))
        return 'Revisá el nombre y el WhatsApp del cliente.'
      if (delivery && (!zone || !mapsUrl(f.map) || f.reference.length>350 || f.district.trim().length<2 || f.reference.trim().length < 3))
        return 'Elegí la ciudad, pegá la ubicación y escribí una referencia.'
      if (shipping && (f.city.trim().length < 2 || f.document.trim().length < 3 || f.carrier.trim().length < 2))
        return 'Completá la ciudad, la cédula y la transportadora.'
    }
    if (n === 0 && shipping && !atLeast(f.day, '13:00', b.data.now, 0))
      return 'La recepción de encomiendas cerró a las 13:00. Elegí otro día.'
    if (
      n === 3 &&
      ((f.method === 'split' && !(bank > 0 && cash > 0)) || (cash && f.tender !== '' && f.tender < cash))
    )
      return 'Revisá el monto de la transferencia y el efectivo.'
  }
  async function submit(e) {
    e.preventDefault()
    if (saving || !b.data || !draft) return
    for (let n = 0; n <= step; n++) {
      const error = validate(n)
      if (error) {
        goto(n)
        warn(error)
        requestAnimationFrame(()=>document.querySelector(".lg-order [role=alert]")?.focus())
        return
      }
    }
    if (step < 4) return goto(step + 1)
    setSaving(true)
    const tab=contactLink()?window.open('about:blank','_blank'):null
    if(tab)tab.opener=null
    key.current ||= crypto.randomUUID()
    try {
      const { data, error } = await supabase.rpc('delivery_order', {
        p_request: key.current,
        p_data: {
          ...f,
          payer:bank?f.payer:'',
          slot:f.service==='delivery'?f.slot:'',
          map: delivery ? f.map : '',
          reference: delivery ? f.reference : '',
          district: delivery ? f.district : '',
          carrier: shipping ? f.carrier : '',
          document: shipping ? f.document : '',
          fee,
          transfer: bank,
          tender: cash && f.tender !== '' ? f.tender : null,
          items: items.map(({ product_id, quantity, price, base }) => ({ product_id, quantity, price, base })),
        },
      })
      if (error) throw error
      const q={...data,seller:b.data.proposals.find(p=>p.id===data.id)?.seller||data.seller||''}
      setSaved(q)
      try{sessionStorage.removeItem(draft)}catch{ /* Reintentar mantiene el identificador. */ }
      if(tab&&data.state==='pending')tab.location.replace(contactLink(requestText(q)))
      else tab?.close()
      window.scrollTo({ top: 0 })
    } catch (err) {
      tab?.close()
      warn(err.message || 'Revisá Mis ventas antes de volver a enviar.')
      b.refresh()
    } finally {
      setSaving(false)
    }
  }
  const choices = products
    ?.filter(
      (p) =>
        !items.some((i) => i.product_id === p.id) &&
        compact(search)
          .split(' ')
          .every((t) => compact([p.name, p.sku, p.brand, p.model, p.slug].join(' ')).includes(t)),
    )
    .slice(0, 8)
  return (
    <ResellerPanelLayout>
      <section className="lg lg-order">
        <Link className="lg-back" to="/panel/ventas">
          <ArrowLeft size={17} />
          Mis ventas
        </Link>
        <Feedback b={b} />
        {saved ? (
          <div className="lg-box lg-stack">
            <CheckCircle2 size={38} color="#087455" />
            <h1>Solicitud SOL-{saved.ref}</h1>
            <strong>Pendiente de aprobación</strong>
            <p>Quedó guardada. Enviá el mensaje en WhatsApp y esperá la respuesta del local antes de prometer la entrega.</p>
            <ShareRequest q={saved}/>
            <Link className="lg-btn primary" to="/panel/ventas">Ir a Mis ventas</Link>
          </div>
        ) : (
          b.data && (
            <form onSubmit={submit} className="lg-box lg-stack">
              {resumed&&<div className="lg-between"><span>Retomaste un borrador</span><button type="button" onClick={()=>{if(window.confirm('¿Descartar los cambios de este borrador?')){sessionStorage.removeItem(draft);window.location.reload()}}}>Descartar</button></div>}
              <div className="lg-between">
                <small>Paso {step + 1} de 5</small>
                <progress value={step + 1} max="5" />
              </div>
              <h1>{titles[step]}</h1>
              <fieldset className="lg-stack" disabled={saving} key={step}>
                {step===0&&<>
 <div className="lg-tabs">{['delivery','pickup','shipping'].map(t=><button type="button" key={t} aria-pressed={t===f.service||(express&&t==='delivery')} onClick={()=>{if(t!==f.service)patch({service:t,city:'',slot:'',personal:false,method:t==='shipping'?'transfer':'cash',tender:'',transfer:''})}}>{service[t]}</button>)}</div>
 {delivery&&<City opts={opts} city={f.city} choose={city=>patch({city,slot:''})}/>}
 {shipping&&field('city','Ciudad de destino',{required:true,minLength:2})}
 {f.service==='pickup'&&<Pickup personal={f.personal} change={personal=>patch({personal,recipient:'',contact:''})}/>}
 {(!delivery||!!zone)&&<Schedule f={f} opts={opts} change={patch} express refNumber={revision&&'SOL-'+revision.ref}/>}
 </>}
 {step === 1 && (
                  <>
                    {items.map((i) => (
                      <div className="lg-stack lg-block" key={i.product_id}>
                        <div className="lg-item">
                          <Photo url={i.img} />
                          <strong className="lg-grow">{i.name}</strong>
                          <button type="button" onClick={() => edit(i.product_id, { quantity: 0 })}>
                            Quitar
                          </button>
                        </div>
                        <div className="lg-between">
                          Cantidad
                          <div className="lg-row">
                            <button
                              type="button"
                              aria-label="Restar unidad"
                              disabled={i.quantity === 1}
                              onClick={() => edit(i.product_id, { quantity: i.quantity - 1 })}
                            >
                              <Minus size={17} />
                            </button>
                            <strong>{i.quantity}</strong>
                            <button
                              type="button"
                              aria-label="Sumar unidad"
                              disabled={i.quantity >= Math.min(i.stock ?? 999, 999)}
                              onClick={() => edit(i.product_id, { quantity: i.quantity + 1 })}
                            >
                              <Plus size={17} />
                            </button>
                          </div>
                        </div>
                        <Money
                          label="Tu precio de venta por unidad (Gs.)"
                          required
                          value={i.price}
                          onChange={(price) => edit(i.product_id, { price })}
                        />
                        <small>Precio base {money(i.base)} por unidad</small><strong>Subtotal {money(i.price*i.quantity)} · Ganancia {money((i.price-i.base)*i.quantity)}</strong>
                      </div>
                    ))}
                    <label>
                      {items.length ? 'Agregar otro producto' : 'Buscar por nombre o modelo'}
                      <input
                        type="search"
                        value={search}
                        placeholder="Ej. linterna"
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                    {(!items.length || search) && (
                      <div className="lg-list">
                        {choices?.map((p) => (
                          <button
                            type="button"
                            className="lg-item"
                            key={p.id}
                            onClick={() => {
                              setItems([...items, newItem(p)])
                              setSearch('')
                              warn('')
                            }}
                          >
                            <Photo url={p.main_image_url} />
                            <span className="lg-grow">
                              {p.name}
                              <small>
                                {catalogAvailability(p).label} · Base {money(p.wholesale_price)}
                              </small>
                            </span>
                            <Plus size={18} />
                          </button>
                        ))}
                        {!products
                          ? 'Cargando catálogo…'
                          : !choices.length
                            ? 'Sin productos disponibles para esta búsqueda.'
                            : null}
                      </div>
                    )}
                  </>
                )}
                {step===2&&<>
 {field('name',f.personal?'Nombre y apellido del revendedor que retira':'Nombre y apellido',{required:true,minLength:3,maxLength:120})}
 {field('phone',f.personal?'WhatsApp del revendedor':'WhatsApp del cliente',{required:true,type:'tel',minLength:8,maxLength:25})}
 <Recipient f={f} change={patch}/>
 {shipping&&<>{field('document','Cédula del destinatario',{required:true,maxLength:30})}{field('carrier','Transportadora',{required:true,maxLength:100})}<small>El flete se paga en destino.</small></>}
 {field('note','Nota para el local (opcional)',{maxLength:300})}
 </>}
 {step === 3 && (
                  <>
                    <p>{summary}</p>
                    <label>
                      Forma de pago
                      <select
                        value={f.method}
                        onChange={(e) => set({ ...f, method: e.target.value, tender: '', transfer: '' })}
                      >
                        {!shipping && <option value="cash">Efectivo al recibir</option>}
                        <option value="transfer">Transferencia</option>
                        {delivery && <option value="split">Efectivo y transferencia</option>}
                      </select>
                    </label>
                    {f.method === 'split' && (
                      <Money
                        required
                        label="Por transferencia (Gs.)"
                        value={f.transfer}
                        onChange={(v) => change('transfer', v)}
                      />
                    )}
                    {delivery && (
                      <small>El cliente paga el envío{express ? ' según la cotización.' : '.'}</small>
                    )}
                    {cash > 0 && (
                      <>
                        <strong>Efectivo a cobrar {money(cash)}</strong>
                        <Money
                          value={f.tender}
                          onChange={(v) => change('tender', v)}
                          label="Si necesita vuelto, ¿con cuánto paga? (Gs.)"
                        />
                        {f.tender !== '' && f.tender >= cash && <p>Vuelto {money(f.tender - cash)}</p>}
                      </>
                    )}
                    {bank>0&&field('payer','Nombre del titular de la transferencia',{required:true,minLength:2,maxLength:120})}
                    <Invoice f={f} change={patch}/>
                    {bank > 0 && <p>El local debe verificar la transferencia de {money(bank)}.</p>}
                  </>
                )}
                {step === 4 && (
                  <>
                    <div className="lg-between">
                      <strong>{f.name}</strong>
                      <button type="button" onClick={() => goto(2)}>
                        Editar
                      </button>
                    </div>
                    <p>
                      {f.phone} · {cityLabel(f.city)} {delivery && f.reference} {shipping && f.carrier}
                    </p>
                    {delivery && <External href={mapsUrl(f.map)}>Ver ubicación</External>}
                    <p>{summary}</p>
                    {items.map((i) => (
                      <div key={i.product_id} className="lg-between">
                        <span>
                          {i.quantity} × {i.name}
                        </span>
                        <strong>{money(i.quantity * (f.personal?i.base:i.price))}</strong>
                      </div>
                    ))}
                    <p>
                      Envío {shipping ? 'en destino' : money(fee)} {express && '· sujeto a cotización'}
                    </p>
                    {bank > 0 && <p>Transferencia {money(bank)}</p>}
                    {cash > 0 && (
                      <p>
                        Efectivo {money(cash)} {f.tender !== '' ? ' · Vuelto ' + money(f.tender - cash) : ''}
                      </p>
                    )}
                    <small>
                      {f.personal?'Ganancia por cuenta propia. No se liquida el lunes.':'Tu ganancia se suma al entregar y cobrar.'} {f.invoice==='yes'?'Factura para '+f.buyer?.name:'Sin factura'}
                    </small>
                  </>
                )}
                {items.length > 0 && (
                  <div className="lg-stack lg-soft">
                    <div className="lg-between">
                      {f.personal?'Pagás a Camaraza':express ? 'Total estimado' : 'Total del cliente'}
                      <strong>{money(due)}</strong>
                    </div>
                    <div className="lg-between">
                      Tu ganancia<strong>{money(profit)}</strong>
                    </div>
                  </div>
                )}
                {problem && (
                  <p tabIndex={-1} className="lg-alert red" role="alert">
                    {problem}
                  </p>
                )}
                <button className="primary" disabled={!draft||saving} type="submit">
                  {saving ? 'Enviando…' : next[step]}
                </button>
                {step > 0 && (
                  <button type="button" onClick={() => goto(step - 1)}>
                    Atrás
                  </button>
                )}
                {step === 1 && contactLink() && (
                  <External href={contactLink('Necesito ayuda con una entrega.')}>
                    Consultar con Camaraza
                  </External>
                )}
              </fieldset>
            </form>
          )
        )}
      </section>
    </ResellerPanelLayout>
  )
}
