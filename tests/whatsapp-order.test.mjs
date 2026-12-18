import test from 'node:test'
import assert from 'node:assert/strict'
import { newOrder, orderAmounts, orderError, orderMessage, whatsappOrderLink } from '../src/lib/whatsappOrder.js'
import { clearOrderDraft, readOrderDraft, saveOrderDraft } from '../src/lib/orderDraft.js'

const product = {
  id: 'p1', name: 'Cámara de prueba', model: 'A-101', available_stock_quantity: 3,
  wholesale_price: '72000', trade_price: 49000, suggested_price: '110000', cost_price: 35000
}
const order = {
  ...newOrder(product), qty: 2, client: 'Prueba & ejemplo', phone: '0981 000 000',
  city: 'San Lorenzo', address: 'Calle de prueba 123', from: '12:30', until: '17:30', fee: '15000',
  change: 'yes', tender: '250000', invoice: 'yes', business: 'Empresa de prueba', ruc: '1234567-8', email: 'test+1@example.org'
}

test('Usa el precio de reventa por unidad, excluye envío de ganancia y admite precio propio', () => {
  assert.equal(order.price, '110000')
  const amounts = orderAmounts(product, order)
  assert.equal(amounts.gain, 76000)
  assert.equal(amounts.total, 235000)
  assert.equal(amounts.change, 15000)
  assert.equal(orderAmounts(product, { ...order, price: '70000' }).gain, -4000)
  assert.equal(orderAmounts({ ...product, wholesale_price: null }, order).gain, null)
  assert.equal(newOrder(product, 125000).price, '125000')
  assert.equal(newOrder({ ...product, suggested_price: null }).price, '')
  assert.equal(orderError(product, { ...order, qty: 4 }).field, 'qty')
})

test('El pedido al WhatsApp de Camaraza contiene solo los datos de venta solicitados', () => {
  assert.equal(orderError(product, order), null)
  const message = orderMessage(product, order)
  const url = new URL(whatsappOrderLink(message))
  assert.equal(url.origin + url.pathname, 'https://wa.me/595986771522')
  assert.equal(url.searchParams.get('text'), message)
  for (const value of ['Prueba & ejemplo', '0981 000 000', 'Cámara de prueba · A-101', '110.000', '220.000', '235.000',
    'San Lorenzo', 'Calle de prueba 123', '12:30', '17:30', 'Efectivo', '250.000', 'Vuelto:* 15.000',
    'Empresa de prueba', '1234567-8', 'test+1@example.org']) assert.ok(message.includes(value), value)
  assert.doesNotMatch(message, /ganancia|pérdida|base|mayorista|comisión|\b(72|76|38|49|35)\.000/i)
})

test('Al cambiar a retiro y transferencia omite envío, efectivo y factura descartada', () => {
  const pickup = { ...order, route: 'pickup', payment: 'bank', invoice: 'no' }
  assert.equal(orderError(product, pickup), null)
  const message = orderMessage(product, pickup)
  assert.match(message, /Pasar a buscar/)
  assert.match(message, /Transferencia/)
  assert.match(message, /Total a cobrar: 220\.000/)
  assert.doesNotMatch(message, /Efectivo|Vuelto|250\.000|Lorenzo|Calle|Horario|15\.000|Correo|RUC|Empresa|@/i)
  assert.match(orderMessage(product, { ...pickup, payment: 'cash', change: 'no' }), /Vuelto:\* No/)
})

test('Encomienda acepta horario límite sin hora de inicio y envío gratuito', () => {
  const parcel = { ...order, route: 'parcel', agency: 'Transportadora QA', from: '', fee: '0' }
  assert.equal(orderError(product, parcel), null)
  const message = orderMessage(product, parcel)
  assert.match(message, /Encomienda al interior/)
  assert.match(message, /Transportadora QA/)
  assert.match(message, /Sin costo/)
  assert.match(message, /Hasta las 17:30/)
  assert.match(message, /Vuelto:\* 30\.000/)
})

test('No avanza si faltan datos o si los importes y horarios no son válidos', () => {
  for (const [field, value] of Object.entries({
    client: ' ', phone: '1234', price: '0', fee: '', address: '', city: '', until: '11:35',
    tender: '235000', business: '', ruc: '---', email: 'correo@'
  })) assert.equal(orderError(product, { ...order, [field]: value }).field, field)
})

test('El último pedido queda acotado a su cuenta, producto y pestaña, sin valores de campos ocultos', () => {
  const session = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    setItem: (k, v) => session.set(k, v), getItem: k => session.get(k), removeItem: k => session.delete(k)
  } })
  try {
    const values = { ...order, payment: 'bank', route: 'pickup', invoice: 'no' }
    assert.ok(saveOrderDraft('cuenta1', product, values))
    assert.equal(readOrderDraft('otra', product, newOrder(product)), null)
    assert.equal(readOrderDraft('cuenta1', { id: 'p2' }, newOrder(product)), null)
    const restored = readOrderDraft('cuenta1', product, newOrder(product))
    assert.equal(restored.client, values.client)
    for (const key of ['ruc', 'email', 'business', 'address', 'tender', 'city', 'fee']) assert.equal(restored[key], '')
    clearOrderDraft()
    assert.equal(session.size, 0)
  } finally {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  }
})
