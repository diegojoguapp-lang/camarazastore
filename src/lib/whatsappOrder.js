import { catalogAvailability, resalePrices } from './resellerCatalog.js'

export const orderPhone = '0986 771 522'
export const deliveryTypes = { pickup: 'Pasar a buscar', delivery: 'Delivery', parcel: 'Encomienda al interior' }

export function newOrder(product, own) {
  const { base, suggested } = resalePrices(product)
  const price = Number.isSafeInteger(Number(own)) && Number(own) > 0 && Number(own) >= base ? Number(own) : suggested
  return {
    price: price ? String(price) : '', qty: 1, client: '', phone: '',
    route: 'delivery', city: '', fee: product.delivery_included ? '0' : '', agency: '', address: '', from: '', until: '',
    payment: 'cash', change: 'no', tender: '', invoice: 'no', business: '', ruc: '', email: ''
  }
}

const clean = text => String(text ?? '').replace(/[\s\u202a-\u202e\u2066-\u2069]+/g, ' ').trim()
const amount = text => /^\d{1,12}$/.test(String(text)) ? Number(text) : null
const money = value => value == null ? 'Por completar' : Number(value).toLocaleString('es-PY') + ' Gs.'

export function orderAmounts(product, order) {
  const price = amount(order.price) || null
  const { base } = resalePrices(product)
  const quantity = Number(product.available_stock_quantity)
  const stock = catalogAvailability(product)
  const limit = product.track_inventory !== false && Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null
  const shipping = order.route !== 'pickup'
  const fee = shipping ? amount(order.fee) : 0
  const subtotal = price == null ? null : price * order.qty
  const total = subtotal == null || fee == null ? null : subtotal + fee
  const gain = price != null && base != null ? (price - base) * order.qty : null
  const cash = order.payment === 'cash'
  const needsChange = cash && order.change === 'yes'
  const tender = needsChange ? amount(order.tender) : null
  const change = tender != null && total != null && tender > total ? tender - total : null
  return { price, base, stock, limit, gain, subtotal, shipping, fee, total, cash, needsChange, tender, change }
}

export function orderError(product, order, through = 2) {
  const a = orderAmounts(product, order)
  function error(step, field, message) { return { step, field, message } }
  if (!a.price) return error(0, 'price', 'Ingresá el precio de venta por unidad en guaraníes.')
  if (!Number.isSafeInteger(order.qty) || order.qty < 1 || (a.limit && order.qty > a.limit) || !Number.isSafeInteger(a.subtotal)) {
    return error(0, 'qty', 'Revisá la cantidad según el stock disponible.')
  }
  if (!clean(order.client)) return error(0, 'client', 'Escribí el nombre del cliente.')
  if (!/^\+?[\d(). -]+$/.test(clean(order.phone)) || !/^\d{8,15}$/.test(order.phone.replace(/\D/g, ''))) {
    return error(0, 'phone', 'Revisá el número del cliente. Por ejemplo, 0981 000 000.')
  }
  if (through < 1) return null
  if (a.shipping) {
    if (!clean(order.city)) return error(1, 'city', 'Indicá la ciudad donde recibe el cliente.')
    if (a.fee == null) return error(1, 'fee', 'Ingresá el costo del envío. Si es gratis, escribí 0.')
    if (!clean(order.address)) return error(1, 'address', order.route === 'parcel' ? 'Indicá el destino de la encomienda.' : 'Indicá la dirección y una referencia.')
    if (!order.until) return error(1, 'until', 'Indicá hasta qué hora puede recibir el cliente.')
    if (order.from && order.from >= order.until) return error(1, 'until', 'Elegí una hora posterior al inicio del horario.')
  }
  if (through < 2) return null
  if (a.needsChange && a.change == null) return error(2, 'tender', 'Ingresá un monto mayor a ' + money(a.total) + '. Si paga justo, elegí «No» en vuelto.')
  if (order.invoice === 'yes') {
    if (!clean(order.business)) return error(2, 'business', 'Escribí el nombre o la razón social para la factura.')
    if (!/^\d+(?:\s*-\s*\d+)?$/.test(clean(order.ruc))) return error(2, 'ruc', 'Revisá el RUC. Usá números y, si corresponde, un guion.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(order.email))) return error(2, 'email', 'Ingresá un correo válido para la factura.')
  }
  return null
}

// One allowlist for the on-screen chat, the clipboard and the WhatsApp deep link.
// Never serialize the product, the form or the private price calculation into the message.
export function orderMessage(product, order) {
  const { price, shipping, fee, subtotal, total, cash, needsChange, tender, change } = orderAmounts(product, order)
  const line = (label, value) => '*' + label + ':* ' + (clean(value) || 'Por completar')
  const model = clean(product.model)
  const name = clean(product.name)
  const title = model && !name.toLowerCase().includes(model.toLowerCase()) ? name + ' · ' + model : name
  const item = [line('Producto', title), line('Cantidad', order.qty), line(order.qty === 1 ? 'Precio' : 'Precio unitario', money(price))]
  if (order.qty > 1) item.push(line('Subtotal', money(subtotal)))
  const delivery = [line('Entrega', deliveryTypes[order.route])]
  if (shipping) {
    delivery.push(line('Ciudad', order.city))
    if (order.route === 'parcel' && clean(order.agency)) delivery.push(line('Transportadora', order.agency))
    const time = order.from ? 'De ' + order.from + ' a ' + order.until : 'Hasta las ' + order.until
    delivery.push(line('Referencia', order.address), line('Horario', order.until ? time : ''),
      line(order.route === 'parcel' ? 'Costo de encomienda' : 'Costo del delivery', fee === 0 ? 'Sin costo' : money(fee)))
  }
  const payment = [line('Pago', cash ? 'Efectivo' : 'Transferencia')]
  if (needsChange) payment.push(line('Paga con', money(tender)), line('Vuelto', change == null ? 'Por calcular' : money(change)))
  else if (cash) payment.push(line('Vuelto', 'No'))
  const bill = [line('Factura', order.invoice === 'yes' ? 'Sí' : 'No')]
  if (order.invoice === 'yes') bill.push(line('Nombre o razón social', order.business), line('RUC', order.ruc), line('Correo', order.email))
  return [
    ['*Pedido de reventa*'], [line('Cliente', order.client), line('Teléfono', order.phone)],
    item, delivery, payment, bill, ['*Total a cobrar: ' + money(total) + '*']
  ].map(group => group.join('\n')).join('\n\n')
}

export function whatsappOrderLink(message) {
  const destination = '595' + orderPhone.replace(/\D/g, '').slice(1)
  return 'https://wa.me/' + destination + '?text=' + encodeURIComponent(message)
}
