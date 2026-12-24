import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayTotals, orderAmounts, orderGroup } from '../src/lib/dailyOrders.js'
import { flexStatusLabels } from '../src/lib/salesConstants.js'

test('Una entrega parcial conserva el saldo aunque ya tenga movimiento de ingreso', () => {
  const sale = {
    status: 'delivered_pending', flex_logistics: 'delivered', flex_financial: 'partial',
    flex_commercial: 'sold', financial_income_movement_id: 'anticipo',
    amount_received: 50000, total_collected: 160000,
  }
  assert.equal(orderGroup(sale), 'done')
  assert.deepEqual(flexStatusLabels(sale), ['Vendido', 'Entregado', 'Pago parcial'])
  assert.deepEqual(dayTotals([sale]), { count: 1, done: 1, total: 160000, received: 50000, due: 110000 })
  assert.equal(orderAmounts({...sale, status: 'cancelled'}).due, 0)
  assert.equal(orderAmounts({...sale, status: 'returned'}).label, 'Revisar reintegro')
})

test('Un retiro cobrado aún puede estar pendiente de entrega', () => {
  const sale = {status: 'confirmed', fulfillment_type: 'pickup', flex_financial: 'paid',
    amount_received: 160000, total_collected: 160000}
  assert.equal(orderGroup(sale), 'pickup')
  assert.equal(dayTotals([sale]).done, 0)
  assert.equal(orderAmounts(sale).due, 0)
})
