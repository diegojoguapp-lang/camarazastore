import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays,dailySalesLedger,datesBetween,monthEconomics,pacePeriod,simulateClose,targetForDay } from '../src/lib/salesPace.js'

const today='2026-12-12'
const month='2026-12'
const history=[
  {delivered_at:'2026-12-12T02:45:00Z',product_sale_price:120,total_collected:140,camaraza_net_profit:55,quantity:4},
  {delivered_at:'2026-12-12T21:30:00Z',product_sale_price:80,total_collected:80,camaraza_net_profit:25,quantity:2}
]
const entries=[{day:today,amount:40,item_key:'debt'}]
const ledger=dailySalesLedger(history,entries,today)
const base={today,revenue:220,contribution:80,orders:2,ledger,entries,items:[{item_key:'debt',amount:100}]}
test('cuenta pedidos y unidades distintos, excluye delivery del bruto y asigna egresos por fecha de Paraguay',()=>{
  assert.deepEqual(ledger[today],{gross:80,collected:80,profit:25,orders:1,units:2,spent:40})
  assert.equal(ledger[today].profit-ledger[today].spent,-15)
  assert.deepEqual(addDays(Object.values(ledger)),{gross:200,collected:220,profit:80,orders:2,units:6,spent:40})
})
test('intervalos móviles atraviesan año y febrero y la semana termina el domingo',()=>{
  assert.deepEqual(pacePeriod('2027-01','2027-01-02','actual','seven'),{anchor:'2027-01-02',from:'2026-12-27',to:'2027-01-02'})
  assert.equal(pacePeriod('2027-01','2027-01-31','plan','thirty').to,'2027-03-01')
  assert.equal(pacePeriod(month,today,'plan','week').to,'2026-12-13')
  assert.equal(pacePeriod(month,today,'actual','week').from,'2026-12-07')
  assert.equal(pacePeriod(month,today,'plan','month').to,'2026-12-31')
  assert.equal(pacePeriod('2024-02',today,'actual','month').to,'2024-02-29')
})
test('el reparto excluye días cerrados y suma exactamente el saldo mensual aun con cobros parciales hoy',()=>{
  const model=monthEconomics(base,month,'mon-fri')
  assert.equal(model.costs,100)
  const days=datesBetween(today,'2026-12-31')
  const targets=days.map(d=>targetForDay(d,base,model,'mon-fri'))
  assert.equal(targets[0].sales,0)
  assert.equal(targets.reduce((sum,r)=>sum+r.sales,0),model.plan.remainingSales)
  assert.equal(targets[2].units,targets[2].sales*6/220)
  assert.equal(targetForDay('2026-12-11',base,model,'mon-fri'),null)
})
test('la proyección usa días completos, conserva lo obtenido hoy y permite un neto negativo',()=>{
  const model=monthEconomics(base,month,'all')
  assert.equal(model.close,-20+5*19)
  assert.equal(model.breakEven,275)
  const first={...base,today:'2026-12-01',ledger:{},revenue:0,contribution:0,orders:0}
  const empty=monthEconomics(first,month,'all')
  assert.equal(empty.close,null)
  assert.deepEqual(targetForDay(first.today,first,empty,'all'),{sales:null,profit:null,orders:null,units:null})
  assert.equal(monthEconomics({...base,today:'2027-01-01'},month,'all').close,-20)
})
test('el simulador parte del disponible actual y permite escenarios sin margen o sin datos',()=>{
  const plan={free:-1_000_000,gap:101_000_000,days:10}
  assert.deepEqual(simulateClose(plan,50,500000,0.5),{projected:124000000,gap:0,needed:41})
  assert.deepEqual(simulateClose(plan,5,500000,0),{projected:-1000000,gap:101000000,needed:null})
  assert.equal(simulateClose(plan,null,500000,0.5),null)
})
