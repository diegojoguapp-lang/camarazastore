import test from 'node:test'
import assert from 'node:assert/strict'
import { actionFields, initialForm, patchForm, saleAmounts, salePayload } from '../src/components/flexibleSaleModel.js'

const item = { id: 'item1', product_id: 'p1', quantity: 1, unit_sale_price: 160000 }
const sale = {
  id: 's1', version: 'v1', operation_date: '2026-12-23', commercial: 'pending',
  logistics: 'unprepared', items: [item], payment_method: 'transfer', service: 'pickup'
}
const config = {
  today: '2026-12-24', accounts: [{ id: 'cash1', account_type: 'cash' }, { id: 'bank1', account_type: 'bank' }],
  cash_id: 'cash1', bank_id: 'bank1', session_open: false, products: [{id:'p1', available:0}]
}
const edit = (changes = {}, defaults = {}) => initialForm({ ...config, sale: {...sale, ...changes} }, 'edit', defaults)
const action = (form, value) => patchForm(form, actionFields(form, value))

test('Venta rápida de ayer, sin turno, cliente ni stock, permite continuar con los mismos importes', () => {
  const f = initialForm(config, 'quick', { items: [item], operation_date: '2026-12-23', cash_tendered_amount: 200000 })
  const body = salePayload(f)
  assert.equal(body.id, null)
  assert.equal(body.day, '2026-12-23')
  assert.equal(body.amount, 160000)
  assert.equal(body.cash_tendered_amount, 200000)
  assert.equal(body.commercial, 'sold')
  assert.equal(body.logistics, 'delivered')
  assert.deepEqual(salePayload(f, true), { ...body, override: true })
})

test('Pedido sin preparar admite cobro y entrega por transferencia solo tras verificar el monto', () => {
  let f = edit({}, { action:'both', transfer_confirmed:true, confirmed_amount:160000, expected_total:160000 })
  assert.equal(salePayload(f).transferConfirmed, true)
  assert.equal(salePayload(f).logistics, 'delivered')
  for (const patch of [{amount:50000}, {discount:5000}, {fee:9000}, {account_id:'bank2'}, {items:[{...item, product_id:'p2'}]}]) {
    assert.throws(() => salePayload(patchForm(f, patch)), /Verificá/)
  }
  f = edit({}, { action:'collect', transfer_confirmed:true, confirmed_amount:130000, expected_total:130000 })
  assert.throws(() => salePayload(f), /Verificá/)
  assert.equal(salePayload({...f, transferConfirmed:true}).logistics, 'unprepared')
})

test('Pago parcial no cobra el total por omisión. La entrega puede preceder o seguir al pago', () => {
  const f = edit({}, {action:'collect', payment_method:'cash', payment_amount:''})
  assert.throws(() => salePayload(f), /importe mayor/)
  const partial = patchForm(f, {amount:100000})
  assert.equal(saleAmounts(partial).balance, 60000)
  assert.equal(salePayload(partial).amount, 100000)
  assert.equal(saleAmounts(partial).financial, 'Pago parcial')
  const delivery = action(f, 'deliver')
  assert.equal(salePayload(delivery).amount, 0)
  assert.equal(salePayload(delivery).logistics, 'delivered')
  assert.equal(saleAmounts(delivery).financial, 'Pendiente de pago')
  const complete = edit({paid:100000, logistics:'delivered'}, {action:'collect', payment_method:'cash'})
  assert.equal(salePayload(complete).amount, 60000)
  assert.equal(salePayload(complete).logistics, 'delivered')
  const paid = initialForm({...config, sale:{...sale, paid:160000}}, 'collect')
  assert.equal(salePayload(paid).amount, 0)
  assert.equal(salePayload(paid).logistics, 'delivered')
})

test('Editar después del cobro conserva líneas distintas y solo cobra el ajuste si se pide', () => {
  const f = edit({paid:160000, items:[item, {...item, id:'item2', unit_sale_price:50000}], discount:10000, delivery_charged:20000})
  assert.equal(saleAmounts(f).total, 220000)
  assert.equal(salePayload(f).amount, 0)
  assert.equal(salePayload(f).items[1].id, 'item2')
  assert.equal(salePayload(f).version, 'v1')
  assert.equal(salePayload({...action(f, 'collect'), transferConfirmed:true}).amount, 60000)
})

test('Bajar el precio o cancelar no devuelve dinero sin confirmación, incluso en efectivo', () => {
  const f = edit({paid:160000, discount:20000, payment_method:'cash'})
  assert.equal(saleAmounts(f).balance, -20000)
  assert.equal(salePayload(f).amount, 0)
  const refund = action(f, 'refund')
  assert.throws(() => salePayload(refund), /devolución/)
  assert.throws(() => salePayload({...refund, transferConfirmed:true, amount:200000}), /reintegro/)
  assert.equal(salePayload({...refund, transferConfirmed:true}).amount, -20000)
  const cancelled = patchForm(f, {commercial:'cancelled'})
  assert.equal(salePayload(cancelled).amount, 0)
  assert.equal(saleAmounts(action(cancelled, 'refund')).financial, 'Reembolsado')
})

test('Un delivery vencido puede reasignarse y cambiar la entrega sin tocar el dinero', () => {
  const f = edit({paid:160000, service:'delivery', slot:'am', driver_id:'d1', logistics:'in_transit', delivery_schedule:'09:00', delivery_address:'Test'})
  const body = salePayload(patchForm(f, {driver_id:'d2', logistics:'assigned'}))
  assert.equal(body.logistics, 'assigned')
  assert.equal(body.day, '2026-12-23')
  assert.equal(body.driver_id, 'd2')
  assert.equal(body.address, 'Test')
  assert.equal(body.schedule, '09:00')
  assert.equal(body.amount, 0)
})

test('Devolver o cancelar detiene el cobro y mantiene el crédito hasta un reintegro real', () => {
  const f = edit({paid:50000, service:'delivery', driver_id:'d2', logistics:'in_transit'}, {action:'both', invoice:true})
  for (const changes of [{logistics:'returned'}, {commercial:'cancelled'}]) {
    const closed = patchForm(f, changes)
    assert.equal(closed.action, 'save')
    assert.equal(closed.prepareInvoice, false)
    assert.equal(saleAmounts(closed).balance, -50000)
    assert.equal(salePayload(closed).driver_id, null)
    assert.equal(salePayload(closed).amount, 0)
    assert.equal(action(closed, 'refund').amount, 50000)
    const reopen = patchForm(closed, {commercial:'confirmed', logistics:'unprepared'})
    assert.equal(saleAmounts(reopen).balance, 110000)
    assert.equal(salePayload(reopen).amount, 0)
  }
})

test('Un pedido antiguo sin líneas mantiene las unidades y el total aunque no sea divisible', () => {
  const f = edit({items:[], quantity:3, product_id:'p1', product_sale_price:100000})
  const {items} = salePayload(f)
  assert.equal(items.reduce((n, i) => n + i.quantity, 0), 3)
  assert.equal(saleAmounts(f).total, 100000)
})
