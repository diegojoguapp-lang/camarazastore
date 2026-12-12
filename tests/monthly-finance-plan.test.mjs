import assert from 'node:assert/strict'
import test from 'node:test'
import { commitmentStatus, monthlyFinanceSummary, sellingDaysLeft } from '../src/lib/monthlyFinancePlan.js'

const month = '2026-12'
const plan = {
  today: '2026-12-12', revenue: 4_000_000, contribution: 1_000_000, orders: 4,
  items: [{item_key:'rent',amount:600_000,due_from:1,due_by:10},{item_key:'loan',amount:400_000,due_by:25}],
  entries: [{item_key:'rent',amount:530_000},{item_key:null,amount:80_000}],
  reference_revenue:0, reference_contribution:0
}
test('pago parcial y egreso fuera del presupuesto se descuentan una vez', () => {
  const s = monthlyFinanceSummary(plan, month)
  assert.deepEqual([s.posted,s.pending,s.free,s.gap,s.margin,s.days,s.dailySales],[610000,470000,-80000,100080000,0.25,20,20016000])
  assert.equal(commitmentStatus(s.items[0],month,plan.today),'Vencido')
})
test('sobrepago, margen sin ventas y objetivo cubierto', () => {
  const none=monthlyFinanceSummary({...plan,revenue:0,contribution:0,orders:0},month)
  assert.equal(none.dailySales,null)
  assert.equal(monthlyFinanceSummary({...plan,contribution:-20},month).dailySales,null)
  const previous=monthlyFinanceSummary({...plan,revenue:0,contribution:0,orders:0,reference_revenue:100,reference_contribution:10},month)
  assert.equal(previous.margin,0.1)
  const done=monthlyFinanceSummary({...plan,contribution:102000000,entries:[{item_key:'rent',amount:700000}]},month)
  assert.deepEqual([done.items[0].pending,done.pending,done.posted,done.remainingSales,done.dailySales],[0,400000,700000,0,0])
})
test('calendario de Paraguay, años bisiestos y meses cerrados', () => {
  assert.equal(sellingDaysLeft('2024-02','2024-02-28','all'),2)
  assert.equal(sellingDaysLeft('2026-12','2026-12-12','mon-fri'),14)
  assert.equal(sellingDaysLeft('2026-12','2026-12-12','mon-sat'),17)
  assert.equal(sellingDaysLeft('2026-11','2026-12-12','all'),0)
  assert.equal(sellingDaysLeft('2027-01','2026-12-12','all'),31)
})
