import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Minus, Plus } from 'lucide-react'
import { ResellerPanelLayout } from '../components/ResellerPanelLayout'
import { getProducts } from '../lib/api'
import { supabase } from '../lib/supabase'
import { businessDate, shiftDate } from '../lib/operationDates'
import { catalogAvailability, resalePrices } from '../lib/resellerCatalog'
import { contactLink } from '../lib/resellerContact'
import { atLeast, cityLabel, code, compact, dayLabel, mapsUrl, money, service, slotTimes, total } from './model'
import { External, Feedback, MapField, Money, Photo, useBoard } from './ui'

const titles = [
  '¿Qué vas a vender?',
  '¿Quién recibe?',
  'Elegí la entrega',
  '¿Cómo va a pagar?',
  'Revisá tu pedido',
]
const next = [
  'Datos del cliente',
  'Elegir entrega',
  'Forma de pago',
  'Revisar pedido',
  'Enviar pedido a Camaraza',
]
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
  const own = useLocation().state?.own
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
    name: '',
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
    getProducts()
      .then((rows) => {
        if (!active) return
        const allowed = rows.filter((p) => catalogAvailability(p).state === 'available' && resalePrices(p).base)
        setProducts(allowed)
        const first = slug && allowed.find((p) => p.slug === slug)
        if (first) setItems([newItem(first, own)])
        else if (slug) warn('Este producto ya no está disponible. Elegí otro.')
      })
      .catch((e) => {
        if (active) warn(e.message)
      })
    return () => {
      active = false
    }
  }, [slug, own])
  function edit(id, delta) {
    setItems((list) =>
      list.map((i) => (i.product_id === id ? { ...i, ...delta } : i)).filter((i) => i.quantity),
    )
    warn('')
  }
  const today = b.data ? businessDate(b.data.now) : businessDate()
  const zones = b.data?.zones || []
  const zone = zones.find((z) => z.city === f.city)
  const delivery = ['delivery', 'express'].includes(f.service)
  const express = f.service === 'express'
  const shipping = f.service === 'shipping'
  const fee = delivery ? Number(zone?.price || 0) : 0
  const due = total(items, (i) => i.price * i.quantity) + fee
  const profit = total(items, (i) => (i.price - i.base) * i.quantity)
  const bank = f.method === 'transfer' ? due : f.method === 'split' ? Number(f.transfer) : 0
  const cash = due - bank
  const times = express ? [f.start, f.end] : slotTimes[f.slot] || []
  const summary = service[f.service] + ' · ' + dayLabel(f.day) + (delivery ? ' · ' + times.join(' a ') : '')
  function goto(n) {
    setStep(n)
    warn('')
    window.scrollTo({ top: 0 })
  }
  function validate(n) {
    if (n === 0 && items.length > 30) return 'Un pedido admite hasta 30 productos diferentes.'
    if (
      n === 0 &&
      (!items.length ||
        items.some((i) => i.price < i.base || i.quantity < 1 || (i.stock != null && i.quantity > i.stock)))
    )
      return 'Agregá productos disponibles y revisá que el precio cubra la base.'
    if (n === 1) {
      if (f.name.trim().length < 3 || !/^\d{8,15}$/.test(f.phone.replace(/\D/g, '')))
        return 'Revisá el nombre y el WhatsApp del cliente.'
      if (delivery && (!zone || !mapsUrl(f.map) || f.reference.trim().length < 3))
        return 'Elegí la ciudad, pegá la ubicación y escribí una referencia.'
      if (shipping && (f.city.trim().length < 2 || f.document.trim().length < 3 || f.carrier.trim().length < 2))
        return 'Completá la ciudad, la cédula y la transportadora.'
    }
    if (
      n === 2 &&
      (f.day < today ||
        (delivery &&
          (!atLeast(f.day, times[0], b.data.now, !express && f.slot === 'am' ? 60 : 90) ||
            !times[1] ||
            times[1] <= times[0])))
    )
      return 'Elegí un horario disponible.'
    if (n === 2 && shipping && !atLeast(f.day, '13:00', b.data.now, 0))
      return 'La recepción de encomiendas cerró a las 13:00. Elegí otro día.'
    if (
      n === 3 &&
      ((f.method === 'split' && !(bank > 0 && cash > 0)) || (cash && f.tender !== '' && f.tender < cash))
    )
      return 'Revisá el monto de la transferencia y el efectivo.'
  }
  async function submit(e) {
    e.preventDefault()
    if (saving || !b.data) return
    for (let n = 0; n <= step; n++) {
      const error = validate(n)
      if (error) {
        goto(n)
        warn(error)
        return
      }
    }
    if (step < 4) return goto(step + 1)
    setSaving(true)
    key.current ||= crypto.randomUUID()
    try {
      const { data, error } = await supabase.rpc('delivery_order', {
        p_request: key.current,
        p_data: {
          ...f,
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
      setSaved(data)
      window.scrollTo({ top: 0 })
    } catch (err) {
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
            <small>{code(saved.number)}</small>
            <h1>{express ? 'Recibimos tu solicitud Express' : 'Recibimos tu pedido'}</h1>
            <strong>{f.name}</strong>
            <p>{summary}</p>
            <p>
              {express
                ? 'Te avisaremos el costo y horario para que puedas aceptarlos en Mis ventas.'
                : delivery
                  ? 'Falta confirmar con tu cliente la ubicación y el horario.'
                  : shipping
                    ? 'El despacho requiere la transferencia acreditada.'
                    : 'El cliente puede presentar su número de pedido en Caja.'}
            </p>
            <Link className="lg-btn primary" to={'/panel/ventas/' + saved.id}>
              Ver seguimiento
            </Link>
          </div>
        ) : (
          b.data && (
            <form onSubmit={submit} className="lg-box lg-stack">
              <div className="lg-between">
                <small>Paso {step + 1} de 5</small>
                <progress value={step + 1} max="5" />
              </div>
              <h1>{titles[step]}</h1>
              <fieldset className="lg-stack" disabled={saving} key={step}>
                {step === 0 && (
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
                        <small>Precio base {money(i.base)} por unidad</small>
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
                {step === 1 && (
                  <>
                    {field('name', 'Nombre y apellido', { required: true, maxLength: 120 })}
                    {field('phone', 'WhatsApp del cliente', { required: true, type: 'tel', maxLength: 25 })}
                    <div className="lg-tabs">
                      {['delivery', 'pickup', 'shipping'].map((t) => (
                        <button
                          type="button"
                          key={t}
                          aria-pressed={t === f.service || (t === 'delivery' && express)}
                          onClick={() =>
                            set({
                              ...f,
                              service: t,
                              city: '',
                              method: t === 'shipping' ? 'transfer' : 'cash',
                              tender: '',
                            })
                          }
                        >
                          {service[t]}
                        </button>
                      ))}
                    </div>
                    {delivery && (
                      <>
                        <label>
                          Ciudad
                          <select required value={f.city} onChange={(e) => change('city', e.target.value)}>
                            <option value="">Elegir ciudad</option>
                            {zones.map((z) => (
                              <option key={z.city} value={z.city}>
                                {cityLabel(z.city)} · {money(z.price)}
                              </option>
                            ))}
                          </select>
                        </label>
                        {!zones.length && (
                          <p className="lg-alert">
                            El local todavía no habilitó ciudades para delivery. Podés elegir retiro o
                            encomienda.
                          </p>
                        )}
                        {field('district', 'Barrio (opcional)', { maxLength: 100 })}
                        <MapField value={f.map} onChange={(v) => change('map', v)} />
                        {field('reference', 'Referencia de la casa', {
                          required: true,
                          placeholder: 'Ej. portón blanco frente a la plaza',
                          maxLength: 350,
                        })}
                      </>
                    )}
                    {shipping && (
                      <>
                        {field('city', 'Ciudad de destino', { required: true })}
                        {field('document', 'Cédula del destinatario', { required: true, maxLength: 30 })}
                        {field('carrier', 'Transportadora', { required: true, maxLength: 100 })}
                        <small>El cliente paga el flete en destino.</small>
                      </>
                    )}
                    {f.service !== 'pickup' &&
                      field('recipient', 'Si recibe otra persona, escribí su nombre', { maxLength: 100 })}
                  </>
                )}
                {step === 2 && (
                  <>
                    <div className="lg-row">
                      {[0, 1].map((d) => (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={shiftDate(today, d) === f.day}
                          onClick={() => change('day', shiftDate(today, d))}
                        >
                          {d ? 'Mañana' : 'Hoy'}
                        </button>
                      ))}
                    </div>
                    {shipping && <small>Recibimos pedidos de encomienda hasta las 13:00.</small>}
                    {field(
                      'day',
                      shipping ? 'Día de despacho' : delivery ? 'Día de entrega' : 'Día de retiro',
                      { required: true, type: 'date', min: today, max: shiftDate(today, 30) },
                    )}
                    {delivery && (
                      <>
                        <p>
                          {cityLabel(f.city)} · Envío normal {money(fee)}
                        </p>
                        {Object.entries(slotTimes).map(([k, [a, z]]) => {
                          const open = atLeast(f.day, a, b.data.now, k === 'am' ? 60 : 90)
                          return (
                            <button
                              key={k}
                              type="button"
                              disabled={!open}
                              aria-pressed={!express && f.slot === k}
                              className="lg-between"
                              onClick={() => set({ ...f, service: 'delivery', slot: k })}
                            >
                              {a} a {z}{' '}
                              <span>{open ? 'Hasta las ' + (k === 'am' ? '08:30' : '12:30') : 'Cerrado'}</span>
                            </button>
                          )
                        })}
                        <small>Los turnos están sujetos a confirmación del local.</small>
                        <button
                          type="button"
                          aria-pressed={express}
                          onClick={() => change('service', express ? 'delivery' : 'express')}
                        >
                          {express ? 'Volver a turno normal' : 'Consultar Express'}
                        </button>
                        {express && (
                          <>
                            <p>
                              Pedí un horario de hasta 5 horas con 90 minutos de anticipación. El envío puede
                              tener un costo adicional. Antes de coordinar vas a ver la propuesta.
                            </p>
                            <div className="lg-two">
                              {field('start', 'Desde', { required: true, type: 'time' })}
                              {field('end', 'Hasta', { required: true, type: 'time' })}
                            </div>
                          </>
                        )}
                      </>
                    )}
                    {field('note', 'Nota para el local (opcional)', { maxLength: 300 })}
                  </>
                )}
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
                    {bank > 0 && <p>El local debe verificar la transferencia de {money(bank)}.</p>}
                  </>
                )}
                {step === 4 && (
                  <>
                    <div className="lg-between">
                      <strong>{f.name}</strong>
                      <button type="button" onClick={() => goto(1)}>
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
                        <strong>{money(i.quantity * i.price)}</strong>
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
                      Tu ganancia se suma cuando el pedido se entrega y se cobra. El cliente no ve ese monto.
                    </small>
                  </>
                )}
                {items.length > 0 && (
                  <div className="lg-stack lg-soft">
                    <div className="lg-between">
                      {express ? 'Total estimado' : 'Total del cliente'}
                      <strong>{money(due)}</strong>
                    </div>
                    <div className="lg-between">
                      Tu ganancia<strong>{money(profit)}</strong>
                    </div>
                  </div>
                )}
                {problem && (
                  <p className="lg-alert red" role="alert">
                    {problem}
                  </p>
                )}
                <button className="primary" type="submit">
                  {saving ? 'Enviando…' : step === 4 && express ? 'Pedir disponibilidad y precio' : next[step]}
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
