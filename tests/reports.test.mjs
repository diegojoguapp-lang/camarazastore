import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cashDetail, change, comparisonRange, productRows, progression, reportFilter, reportSummary, salesDetail, withRunningBalance
} from '../src/lib/reportModel.js'
import { formatReportRows, reportRows } from '../src/lib/reportExport.js'

const summary = reportSummary({
  date_from:'2026-12-01',date_to:'2026-12-03',delivered_count:2,cancelled_count:0,
  revenue:300000,operating_profit:60000,expenses:20000,net_profit:40000,
  cash_income:90000,cash_expense:120000,channels:[{kind:'reseller',commissions_generated:25000,revenue:300000,operating_profit:60000}],
  products:[{id:'p',name:'Bloques',units:2,revenue:260000,profit:60000,stock:0,units_30:4}],
  resellers:[{name:'=2+3',commission:25000}],cancellation_reasons:[{reason:'out_of_stock',count:1}]
})

test('reports compare adjacent periods of the same length across years and leap days',()=>{
  assert.deepEqual(reportFilter('last','2024-03-15'),{period:'custom',from:'2024-02-01',to:'2024-02-29'})
  assert.equal(reportFilter('7d','2026-01-03').from,'2025-12-28')
  assert.equal(reportFilter('30d','2026-01-03').from,'2025-12-05')
  assert.deepEqual(comparisonRange({date_from:'2026-12-01',date_to:'2026-12-15'}),
    {period:'custom',from:'2026-11-16',to:'2026-11-30'})
  assert.equal(comparisonRange({date_from:'2026-01-01',date_to:'2026-01-01'}).from,'2025-12-31')
})

test('report metrics distinguish percentages, points, signed changes and missing denominators',()=>{
  assert.equal(summary.average,150000)
  assert.equal(summary.margin,20)
  assert.equal(summary.commissions_generated,25000)
  assert.equal(summary.flow,-30000)
  assert.equal(change('flow',-15000,-30000).good,true)
  assert.equal(change('cancelled_count',0,1).good,true)
  assert.equal(change('cash_expense',50,25).good,false)
  assert.equal(change('revenue',50,0).text,'Sin base')
  assert.equal(change('margin',20,10).text,'+10,0 pp')
  assert.equal(change('margin',null,10).text,'Sin base')
  assert.equal(reportSummary({delivered_count:0,revenue:0,operating_profit:0}).margin,null)
})

test('daily amounts follow Paraguay midnight and validate totals before plotting',()=>{
  const sale = (delivered_at,total_collected,camaraza_net_profit,fee)=>({
    delivered_at,total_collected,camaraza_net_profit,items:[{product_id:'p',line_commission_total:fee}]
  })
  const rows = [
    sale('2026-12-01T02:59:59Z',50000,5000,1000),
    sale('2026-12-01T03:00:00Z',120000,65000,12000),
    sale('2026-12-04T02:59:59Z',180000,-5000,13000),
    sale('2026-12-04T03:00:00Z',10000,2000,1000)
  ]
  const detail = salesDetail(summary,rows)
  assert.deepEqual(progression(detail.points,'revenue',false),[120000,0,180000])
  assert.deepEqual(progression(detail.points,'operating_profit',true),[65000,65000,60000])
  assert.equal(productRows(summary,detail)[0].fee,25000)
  assert.equal(salesDetail(summary,rows.slice(2)),null)
  assert.equal(salesDetail({...summary,revenue:300001},rows),null)
})

test('cash excludes transfers and opening balances while retaining signed reversals and empty days',()=>{
  const rows = [
    ['transfer_in','income',50000],['transfer_out','expense',50000],['opening_balance','income',200000],
    ['sale_income','income',90000],['reversal','expense',30000],['purchase_payment','expense',90000]
  ].map(([movement_type,direction,amount],id)=>({
    movement_type,direction,amount,id,occurred_at:'2026-12-02T12:00:00Z',account:{name:'Caja'}
  }))
  const cash = cashDetail(summary,rows)
  assert.equal(cash.movements.length,3)
  assert.equal(cash.spending[0].amount,90000)
  assert.deepEqual(progression(cash.points,'flow',true),[0,-30000,-30000])
  assert.deepEqual(withRunningBalance(cash,50000,20000).movements.map(r=>r.balance),[140000,110000,20000])
  assert.equal(withRunningBalance(cash,50000,10000).movements[0].balance,undefined)
  assert.equal(cashDetail(summary,rows.slice(0,5)),null)
})

test('export retains all records and protects both the spreadsheet and CSV against formulas',()=>{
  const rows = reportRows(summary,null,productRows(summary),null)
  const csv = formatReportRows(rows,true)
  for (const value of ['Bloques','Revendedores','Sin stock','25000','-30000',"'=2+3"]) assert.ok(csv.includes(value))
  assert.equal(formatReportRows([['"dato";','\t@a',-100]],true),'"""dato"";";"\' @a";"-100"')
  assert.equal(formatReportRows([['nombre\n=1',' =1']],false),"nombre =1\t' =1")
})
