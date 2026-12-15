import test from 'node:test'
import assert from 'node:assert/strict'
import { resellerSummary, salesTrend, visibleSellers } from '../src/lib/resellerStatistics.js'

const account = { registered:true, is_active:true, full_name:'María Ruiz', reseller_code:'REV-0123', phone:'0981000000',
  orders:1, units:3, gross:310000, cost:200000, shipping:10000, earned:70000, pending:0, net:30000 }
const sellers = [
  account,
  {...account, full_name:'Luis Ortiz',reseller_code:'REV-0124',is_active:false,orders:0,units:0,gross:0,cost:0,shipping:0,earned:0,net:0,pending:50000},
  {...account, full_name:'Teresa Vera',reseller_code:'REV-0125',orders:4,units:8,gross:650000,cost:420000,shipping:10000,earned:130000,net:90000}
]

test('revendedores con una venta, unidades, envío y comisiones generadas se cuentan por separado',()=>{
  assert.deepEqual(resellerSummary(sellers),{
    accounts:3,inactive:1,withSales:2,orders:5,units:11,gross:960000,cost:620000,shipping:20000,earned:200000,net:120000
  })
  const totals=resellerSummary([{...account,registered:false},...sellers])
  assert.equal(totals.accounts,3)
  assert.equal(totals.gross,1270000)
  assert.equal(totals.withSales,2)
  assert.equal(resellerSummary([]).net,0)
})

test('buscar, ordenar y filtrar no altera los totales ni el orden original',()=>{
  const before=resellerSummary(sellers)
  assert.equal(visibleSellers(sellers,'','all','gross',false)[0].full_name,'Teresa Vera')
  assert.equal(visibleSellers(sellers,'maria 0123','sales','name',true)[0],account)
  assert.equal(visibleSellers(sellers,'','none','orders',false)[0].full_name,'Luis Ortiz')
  assert.deepEqual(visibleSellers(sellers,'luis','sales','orders',false),[])
  assert.equal(sellers[0],account)
  assert.deepEqual(resellerSummary(sellers),before)
})

test('evolución con días sin ventas, inicio de mes, año bisiesto y cambio de año',()=>{
  const days=salesTrend({first:'2024-02-28',last:'2024-03-01',trend:{0:123,2:200}},'week')
  assert.deepEqual(days.map(d=>d.total),[123,0,200])
  const months=salesTrend({first:'2025-12-31',last:'2026-02-01',trend:{1:200}},'history')
  assert.deepEqual(months.map(d=>d.total),[0,200,0])
  assert.match(months[1].label,/ene.*2026/i)
  const hours=salesTrend({first:'2026-12-01',last:'2026-12-01',trend:{23:200}},'month')
  assert.equal(hours.length,24)
  assert.deepEqual(hours[23],{label:'23:00',total:200})
})
