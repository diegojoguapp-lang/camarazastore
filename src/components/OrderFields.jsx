import { GuaraniInput } from './GuaraniInput'
import {
  Banknote, Bike, Landmark, LockKeyhole, Mail, MapPin, Minus, Phone, Plus, RefreshCw, Store,
  TrendingDown, TrendingUp, Truck, UserRound
} from 'lucide-react'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { deliveryTypes } from '../lib/whatsappOrder'

const yesNo = [['yes', 'Sí'], ['no', 'No']]
const routes = [['pickup', Store], ['delivery', Bike], ['parcel', Truck]].map(([key, icon]) => [key, deliveryTypes[key], icon])

function Field({ name, label, order, update, error, currency, icon: Icon, multiline, hint, ...props }) {
  const invalid = error?.field === name
  const tag = 'wo-' + name
  const value = order[name]
  const FieldTag = multiline ? 'textarea' : 'input'
  const control = {
    ...props, name, id: tag, value, 'aria-invalid': invalid || undefined,
    'aria-describedby': invalid ? tag + '-error' : undefined
  }
  return <label className="wo-field" htmlFor={tag}>
    <span>{label} {hint && <small>{hint}</small>}</span>
    <span className="wo-input">
      {Icon && <Icon size={17} aria-hidden="true"/>}
      {currency && <span>Gs.</span>}
      {currency ? <GuaraniInput {...control} onAmount={digits => update({ [name]: digits })}/> :
        <FieldTag {...control} onChange={event => update({ [name]: event.target.value })}/>}
    </span>
    {invalid && <span id={tag + '-error'} className="wo-error" role="alert">{error.message}</span>}
  </label>
}

function Options({ name, label, options = yesNo, order, update, compact }) {
  return <fieldset className={'wo-options wo-' + name + (compact ? ' wo-compact' : '')}>
    <legend>{label}</legend>
    <div>{options.map(([value, title, Icon]) =>
      <label key={value} className={order[name] === value ? 'wo-checked' : ''}>
        <input type="radio" name={name} value={value} checked={order[name] === value}
          onChange={() => update({ [name]: value })}/>
        {Icon && <Icon size={23} aria-hidden="true"/>}{title}
      </label>
    )}</div>
  </fieldset>
}

export function OrderProduct({ product, onPick, amounts: a, ...fields }) {
  const { order, update, error } = fields
  const loss = a.gain < 0
  const Trend = loss ? TrendingDown : TrendingUp
  return <>
    <div className="wo-between"><h2>Producto</h2>
      <button type="button" className="wo-link" onClick={onPick}>Cambiar <RefreshCw size={15}/></button>
    </div>
    <div className="wo-item">
      <img src={getDisplayImageUrl(product.main_image_url, { width: 190, height: 190, resize: 'contain' })}
        onError={imageFallback} alt="" width="80" height="80"/>
      <div><strong>{product.name}</strong>
        <p>{product.model && !product.name.includes(product.model) && product.model + ' · '}{a.stock.label}</p>
        <p>Precio base <b>{a.base == null ? 'A consultar' : formatGs(a.base)}</b></p>
      </div>
    </div>
    {a.stock.state !== 'available' && <p className="wo-warning">Confirmá la disponibilidad por WhatsApp antes de comprometer la entrega.</p>}
    <div className="wo-product-row">
      <Field {...fields} name="price" label="Precio de venta" hint="por unidad" currency placeholder="0"/>
      <div className="wo-field">
        <span>Cantidad</span>
        <div className="wo-qty">
          <button type="button" id="wo-qty" aria-label="Quitar una unidad" disabled={order.qty <= 1}
            onClick={() => update({ qty: order.qty - 1 })}><Minus size={18}/></button>
          <output aria-label="Cantidad">{order.qty}</output>
          <button type="button" aria-label="Agregar una unidad" disabled={a.limit != null && order.qty >= a.limit}
            onClick={() => update({ qty: order.qty + 1 })}><Plus size={18}/></button>
        </div>
        {error?.field === 'qty' && <span role="alert" className="wo-error">{error.message}</span>}
      </div>
    </div>
    <div className={'wo-gain' + (loss ? ' wo-loss' : '')}>
      <span><Trend size={21} aria-hidden="true"/></span>
      <div><strong>{loss ? 'Tu pérdida' : 'Tu ganancia'}</strong><small><LockKeyhole size={13}/> Solo vos la ves</small></div>
      <output aria-live="polite">{a.gain != null ? formatGs(Math.abs(a.gain)) : a.base == null ? 'A consultar' : '—'}</output>
    </div>
    <hr/>
    <h2>Datos del cliente</h2>
    <div className="wo-row wo-customer">
      <Field {...fields} name="client" label="Nombre del cliente" icon={UserRound} maxLength={80} placeholder="Nombre y apellido"/>
      <Field {...fields} name="phone" label="Número del cliente" icon={Phone} maxLength={25} type="tel" placeholder="09XX XXX XXX"/>
    </div>
  </>
}

export function OrderDelivery({ amounts, ...fields }) {
  const parcel = fields.order.route === 'parcel'
  return <>
    <Options {...fields} name="route" label="¿Cómo recibe el pedido?" options={routes}/>
    {amounts.shipping ? <>
      <div className="wo-row">
        <Field {...fields} name="city" label="Ciudad" icon={MapPin} maxLength={70} placeholder="Ej. San Lorenzo"/>
        <Field {...fields} name="fee" label={parcel ? 'Costo de encomienda' : 'Costo del delivery'} currency placeholder="0 si es gratis"/>
      </div>
      {parcel && <Field {...fields} name="agency" label="Transportadora" hint="(opcional)" icon={Truck} maxLength={65} placeholder="Empresa de encomiendas"/>}
      <Field {...fields} name="address" label={parcel ? 'Destino y referencia de la encomienda' : 'Dirección y referencia de la ubicación'}
        multiline rows={2} maxLength={200} placeholder={parcel ? 'Sucursal o lugar de entrega' : 'Calle, número y una referencia para llegar'}/>
      <h3>¿En qué horario puede recibir?</h3>
      <div className="wo-row wo-times">
        <Field {...fields} name="from" label="Desde" hint="(opcional)" type="time"/>
        <Field {...fields} name="until" label="Hasta" type="time"/>
      </div>
    </> : <p className="wo-info">El cliente pasa a buscar el producto. Acordá el lugar y la hora con Camaraza por WhatsApp.</p>}
  </>
}

export function OrderPayment({ amounts, ...fields }) {
  return <>
    <Options {...fields} name="payment" label="¿Cómo paga el cliente?" options={[['cash', 'Efectivo', Banknote], ['bank', 'Transferencia', Landmark]]}/>
    {amounts.cash && <Options {...fields} name="change" label="¿Necesita vuelto?" compact/>}
    {amounts.needsChange && <div className="wo-row">
      <Field {...fields} name="tender" label="¿Con cuánto paga?" currency placeholder="0"/>
      <div className="wo-changebox">Vuelto para el cliente
        <output aria-live="polite">{amounts.change == null ? '—' : formatGs(amounts.change)}</output>
      </div>
    </div>}
    <hr/>
    <Options {...fields} name="invoice" label="¿Quiere factura?" compact/>
    {fields.order.invoice === 'yes' && <>
      <div className="wo-row">
        <Field {...fields} name="business" label="Nombre o razón social" maxLength={95} placeholder="A nombre de quién"/>
        <Field {...fields} name="ruc" label="RUC" maxLength={20} placeholder="Ej. 1234567-8"/>
      </div>
      <Field {...fields} name="email" label="Correo para recibir la factura" icon={Mail} type="email" maxLength={120} placeholder="nombre@correo.com"/>
    </>}
  </>
}
