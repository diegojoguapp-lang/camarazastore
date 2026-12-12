import test from 'node:test'
import assert from 'node:assert/strict'
import { dailyUnitProgress } from '../src/lib/dailyUnits.js'
import { dailySalesLedger } from '../src/lib/salesPace.js'

test('la meta cuenta unidades y respeta el cambio de día en Paraguay', () => {
  const sale = (delivered_at,quantity) => ({delivered_at,quantity,product_sale_price:10,total_collected:10,camaraza_net_profit:4})
  const ledger = dailySalesLedger([
    sale('2026-12-12T02:59:59Z',5),
    sale('2026-12-12T03:00:00Z',3),
    sale('2026-12-12T17:00:00Z',16)
  ], [], '2026-12-12')
  assert.equal(ledger['2026-12-12'].orders,2)
  assert.equal(dailyUnitProgress(ledger['2026-12-11'].units).missing,15)
  assert.deepEqual(dailyUnitProgress(ledger['2026-12-12'].units),{sold:19,missing:1,extra:0,percent:95,filled:19})
})

test('la barra llega a 20 y conserva las unidades adicionales y el porcentaje real', () => {
  assert.deepEqual(dailyUnitProgress(0), {sold:0,missing:20,extra:0,percent:0,filled:0})
  assert.deepEqual(dailyUnitProgress('20'), {sold:20,missing:0,extra:0,percent:100,filled:20})
  assert.deepEqual(dailyUnitProgress(25), {sold:25,missing:0,extra:5,percent:125,filled:20})
  for (const invalid of [null,undefined,'',NaN,-1]) assert.equal(dailyUnitProgress(invalid),null)
})
