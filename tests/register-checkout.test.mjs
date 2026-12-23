import assert from 'node:assert/strict'
import test from 'node:test'
import { checkoutProblem, stockMessage } from '../src/lib/registerCheckout.js'

const item = { name: 'Dron', price: 150000, qty: 1, available: 1 }
const sale = { channel: 'counter', method: 'cash', items: [item] }
const paid = { total: 150000, bank: 0, cash: 150000, tender: 150000 }
const reason = (draft = {}, payment = {}) => checkoutProblem({ ...sale, ...draft }, { ...paid, ...payment })

test('Mostrador explica cada dato pendiente y acepta efectivo exacto o con vuelto', () => {
  assert.match(reason({ items: [] }), /Agregá un producto/)
  assert.match(reason({ items: [{ ...item, price: '' }] }), /precio por unidad de Dron/)
  assert.match(reason({ items: [{ ...item, qty: '' }] }), /cantidad de Dron/)
  assert.match(reason({}, { tender: 0 }), /Recibí el importe exacto/)
  assert.match(reason({}, { tender: 100000 }), /50\.000/)
  assert.equal(reason(), '')
  assert.equal(reason({}, { tender: 200000 }), '')
})

test('El producto agotado o reservado queda identificado sin bloquear los artículos sin control de stock', () => {
  assert.equal(stockMessage({ available: 0 }), 'Sin stock disponible')
  assert.equal(stockMessage({ available: null }), '')
  assert.match(reason({ items: [{ ...item, available: 0 }] }), /Dron.*Sin stock/)
  assert.match(reason({ items: [{ ...item, qty: 2 }] }), /Dron.*1 disponible/)
  assert.equal(reason({ items: [{ ...item, available: null }] }), '')
})

test('Caja señala el importe, titular o verificación que falta en transferencias y pagos mixtos', () => {
  const mixed = { method: 'mixed', payer: 'Ana' }
  const amounts = { cash: 100000, bank: 50000, tender: 100000, confirmed: true }
  assert.match(reason(mixed), /transferencia mayor/)
  assert.match(reason(mixed, { ...amounts, cash: -1 }), /menor al total/)
  assert.match(reason({ ...mixed, payer: '' }, amounts), /titular/)
  assert.match(reason(mixed, { ...amounts, confirmed: false }), /confirmación/)
  assert.equal(reason(mixed, amounts), '')
  assert.equal(reason({ method: 'transfer', payer: 'Ana' }, { cash: 0, tender: 0, bank: 150000, confirmed: true }), '')
})

test('La reventa respeta el precio base y pide los datos específicos del canal', () => {
  const reventa = { channel: 'reseller', seller: { id: 1 }, customer: 'Ana', items: [{ ...item, base: 120000 }] }
  assert.match(reason({ ...reventa, seller: null }), /Elegí el revendedor/)
  assert.match(reason({ ...reventa, customer: ' ' }), /nombre del cliente/)
  assert.match(reason({ ...reventa, items: [{ ...item, base: 200000 }] }), /200\.000/)
  assert.equal(reason(reventa), '')
  assert.match(reason({ channel: 'wholesale', buyer: '' }), /correo/)
})

test('El retiro se cobra solo con productos preparados y la verificación de esa revisión', () => {
  const pickup = { personal: true, revision: 'r1', lines: [item] }
  const order = { channel: 'pickup', pickup, items: [] }
  assert.match(reason({ ...order, pickup: { ...pickup, waiting: true } }), /preparado/)
  assert.match(reason(order, { verifiedSeller: 'otra' }), /Verificá/)
  assert.equal(reason(order, { verifiedSeller: 'r1' }), '')
})
