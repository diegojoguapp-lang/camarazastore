import test from 'node:test'
import assert from 'node:assert/strict'
import { dailyCancellation, dayTotals, filterOrders, matchesGroup, orderAmounts, orderCustomerLabel, orderGroup } from '../src/lib/dailyOrders.js'

const sample = {
  sale_number: 194, status: 'confirmed', total_collected: '375000.00', delivery_charged: 35000,
  customer_name_snapshot: 'María Sol', customer_phone_snapshot: '+595 991 000 001', delivery_city: 'Asunción',
  items: [{ product_name_snapshot: 'Set de boxeo' }, { product_name_snapshot: 'Guantes' }]
}

test('el resumen cuenta pedidos activos, descuenta anticipos y omite anulados', () => {
  const orders = [
    sample,
    { ...sample, status: 'out_for_delivery', amount_received: '75000' },
    { ...sample, status: 'delivered_paid', amount_received: 0, register_transfer_amount: 100000, cash_tendered_amount: 300000 },
    { ...sample, financial_income_movement_id: 'cobro' },
    { ...sample, status: 'cancelled', amount_received: 120000 }
  ]
  assert.deepEqual(dayTotals(orders), { count: 4, done: 1, total: 1500000, received: 825000, due: 675000 })
  assert.equal(orderAmounts(orders[1]).label, 'Con anticipo')
  assert.equal(orderAmounts(orders[2]).label, 'Cobrado')
  assert.equal(orderAmounts(orders[4]).due, 0)
  assert.equal(orderAmounts({ ...sample, amount_received: 400000 }).received, 375000)
  assert.equal(orderAmounts({ ...sample, payment_timing: 'prepaid' }).due, 375000)
})

test('estado de entrega y cobro son independientes', () => {
  assert.equal(orderGroup({ ...sample, financial_income_movement_id: 'cobro' }), 'coordinate')
  assert.equal(orderGroup({ ...sample, fulfillment_type: 'pickup', status: 'preparing' }), 'pickup')
  assert.equal(orderGroup({ ...sample, status: 'out_for_delivery' }), 'route')
  assert.equal(orderGroup({ ...sample, fulfillment_type: 'pickup', status: 'delivered_paid' }), 'done')
  assert.equal(matchesGroup({ ...sample, status: 'cancelled' }, 'pending'), false)
  assert.equal(matchesGroup({ ...sample, status: 'cancelled' }, 'cancelled'), true)
  assert.equal(matchesGroup({ ...sample, status: 'preparing' }, 'pending'), true)
})

test('cancelar requiere un motivo válido y conserva la explicación para retiros y envíos', () => {
  for (const status of ['confirmed','preparing','out_for_delivery']) {
    const order = { ...sample, status, fulfillment_type:'delivery' }
    assert.equal(dailyCancellation(order,'','nota'),null)
    assert.equal(dailyCancellation(order,'other','   '),null)
    assert.equal(dailyCancellation(order,'missed_pickup',''),null)
    assert.deepEqual(dailyCancellation(order,'no_response','  Dos intentos  '),
      { cancellation_reason:'no_response', notes:'Dos intentos' })
  }
  const pickup = { ...sample, fulfillment_type:'pickup' }
  assert.deepEqual(dailyCancellation(pickup,'missed_pickup','Se esperó hasta el cierre'),
    { cancellation_reason:'other', notes:'No pasó a retirar el pedido. Se esperó hasta el cierre' })
  for (const status of ['delivered_paid','returned','cancelled']) {
    assert.equal(dailyCancellation({ ...pickup, status },'price',''),null)
  }
})

test('tipo de cliente y búsqueda por revendedor sin confundirlo con el destinatario', () => {
  const direct = { ...sample, sale_type: 'direct' }
  const wholesale = { ...direct, is_wholesale: true }
  const resale = { ...sample, sale_type: 'reseller', status: 'cancelled',
    reseller: { full_name: ' Raúl Giménez ', reseller_code: 'REV-021' } }
  const rows = [direct, wholesale, resale]
  assert.equal(orderCustomerLabel(direct), 'Cliente final')
  assert.equal(orderCustomerLabel(wholesale), 'Mayorista')
  assert.equal(orderCustomerLabel(resale), 'Revendedor · Raúl Giménez')
  assert.equal(orderCustomerLabel(resale, true), 'Revendedor · Raúl Giménez (REV-021)')
  assert.equal(orderCustomerLabel({ ...resale, reseller: { full_name: ' ', reseller_code: 'REV-021' } }), 'Revendedor · REV-021')
  assert.equal(orderCustomerLabel({ ...resale, reseller: null }), 'Revendedor · Sin identificar')
  assert.equal(orderCustomerLabel(sample), 'Sin clasificar')
  assert.deepEqual(filterOrders(rows, 'cliente final', true), [direct])
  assert.deepEqual(filterOrders(rows, 'mayorista', true), [wholesale])
  for (const term of ['revendedor', 'raul REV-021', 'gimenez maria']) {
    assert.deepEqual(filterOrders(rows, term, true), [resale])
  }
})

test('búsqueda por celular local, pedido, ciudad y segundo producto sin alterar el orden original', () => {
  const other = { sale_number: 195, customer: { full_name: 'Ana', phone: '0981123456' } }
  const rows = [sample, other]
  for (const term of ['0991000001', '0991 000 001', 'maria guantes', 'asuncion boxeo', '#000194', 'PED-000194']) {
    assert.deepEqual(filterOrders(rows, term, true), [sample])
  }
  assert.deepEqual(filterOrders(rows, '+595981123456', true), [other])
  assert.deepEqual(filterOrders(rows, 'inexistente', true), [])
  assert.deepEqual(filterOrders(rows, '', true), [other, sample])
  assert.deepEqual(filterOrders(rows, '', false), [sample, other])
})
