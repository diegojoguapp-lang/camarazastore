import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tradeRange, validRange, profitData, restockData, filterRestock, purchasePrefill, shoppingList } from '../src/lib/dailyTrade.js'

const day = '2026-12-16'
const dates = {from:day,to:day}
const products = [
  {id:'a',name:'Hidrolavadora portátil',model:'A-ML8103',barcode:'01843',cost_price:135000,available_stock_quantity:4,
    internal_status:'active',supplier:{id:'s',name:'Sate'},admin_details:{sku:'8103'}},
  {id:'b',name:'Taladro',cost_price:30000,available_stock_quantity:0,internal_status:'active',supplier:{id:'s',name:'Sate'}},
  {id:'c',name:'Sin asignar',internal_status:'active',cost_price:0}
]
const item = (id,n=1) => ({product_id:id,quantity:n,product_name_snapshot:'Producto '+id,line_cost_total:n*100000})
const order = (when,items,status='delivered_paid') => ({
  id:when,sale_number:29,status,delivered_at:when,items,
  product_sale_price:460000,product_cost:300000,reseller_commission:70000,
  total_collected:480000,camaraza_net_profit:90000,sale_type:'reseller'
})
const receipt = (n,when,kind='purchase_entry') => ({movement_type:kind,quantity_delta:n,created_at:when,product_id:'a'})
const today = order(day+'T03:00:00Z',[item('a',2),item('b')])
const excluded = ['confirmed','cancelled','returned','out_for_delivery'].map(status=>({...today,status}))

test('Períodos de calendario, lunes a domingo y fechas personalizadas',()=>{
  assert.deepEqual(tradeRange('today',day),dates)
  assert.deepEqual(tradeRange('this_week',day),{from:'2026-12-14',to:day})
  assert.deepEqual(tradeRange('last_week',day),{from:'2026-12-07',to:'2026-12-13'})
  assert.deepEqual(tradeRange('yesterday','2027-01-01'),{from:'2026-12-31',to:'2026-12-31'})
  assert.ok(validRange(dates))
  assert.ok(!validRange({from:'2026-02-30',to:day}))
  assert.ok(!validRange({from:'2024-01-01',to:day}))
  assert.ok(!validRange({from:day,to:'2026-01-01'}))
})
test('Ganancia neta concilia con Reportes, sin envío ni doble descuento de comisión',()=>{
  const report = {date_from:day,date_to:day,delivered_count:1,operating_profit:90000,expenses:30000,net_profit:60000}
  const info = profitData(report,[...excluded,today,order(day+'T02:59:59Z',[item('a')])])
  assert.equal(info.orders.length,1)
  assert.equal(info.orders[0].code,'PED-000029')
  assert.equal(info.goods,460000)
  assert.equal(info.cost,300000)
  assert.equal(info.commission,70000)
  assert.equal(info.units,3)
  assert.equal(info.net,60000)
  assert.throws(()=>profitData(report,[]),/Actualizá/)
  const loss = profitData({...report,delivered_count:0,operating_profit:0,net_profit:-30000},[])
  assert.equal(loss.net,-30000)
})
test('Reposición suma solo ventas efectivas y prepara las unidades del proveedor seleccionado',()=>{
  const groups=restockData(dates,[...excluded,today,order(day+'T22:00:00Z',[item('c')])],products,[],[])
  assert.equal(groups.length,2)
  assert.equal(groups[0].name,'Sate')
  assert.equal(groups[0].sold,3)
  assert.equal(groups[1].id,'none')
  assert.equal(groups[0].rows[0].available,4)
  const filtered=filterRestock(groups,'s','portatil 01843',true)
  assert.deepEqual(purchasePrefill(filtered[0]),{supplier_id:'s',items:[
    {product_id:'a',name:'Hidrolavadora portátil',quantity:2,unit_cost:135000}
  ]})
  assert.equal(shoppingList(filtered[0]),'Sate\n2 × Hidrolavadora portátil · 8103')
})
test('No compensa entradas anteriores a la venta, ajustes de conteo ni compras anuladas',()=>{
  const events=[receipt(3,day+'T02:00:00Z'),receipt(2,day+'T04:00:00Z','adjustment_in'),receipt(1,day+'T07:00:00Z','manual_entry')]
  const drafts=[{status:'cancelled',items:[item('a',7)]},{status:'draft',items:[item('b')]}]
  const [group]=restockData(dates,[today],products,events,drafts)
  assert.equal(group.need,1)
  assert.equal(group.rows[0].replaced,1)
  assert.equal(group.rows[1].planned,1)
  assert.equal(group.rows[1].need,0)
  assert.equal(purchasePrefill(group).items[0].quantity,1)
  assert.equal(filterRestock([group],'','',true)[0].rows.length,1)
})
test('Una entrada posterior no se descuenta dos veces al consultar días distintos',()=>{
  const tomorrow='2026-12-17'
  const orders=[today,order(tomorrow+'T14:00:00Z',[item('a',3)])]
  const movements=[receipt(4,tomorrow+'T19:00:00Z')]
  const [before]=restockData(dates,orders,products,movements,[])
  const [after]=restockData({from:tomorrow,to:tomorrow},orders,products,movements,[])
  const [all]=restockData({from:day,to:tomorrow},orders,products,movements,[])
  assert.equal(before.need,2)
  assert.equal(after.need,0)
  assert.equal(before.need+after.need,all.need)
  assert.equal(all.sold,6)
  assert.equal(all.need,2)
})
test('Borradores y reposiciones excedentes nunca sugieren cantidades negativas',()=>{
  const [g]=restockData(dates,[today],products,[receipt(8,day+'T09:00:00Z')],[{status:'draft',items:[item('b',7)]}])
  assert.equal(g.need,0)
  assert.equal(purchasePrefill(g).items.length,0)
  assert.deepEqual(filterRestock([g],'','',true),[])
})
