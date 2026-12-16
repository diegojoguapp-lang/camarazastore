import { businessDate, operationRange, shiftDate } from './operationDates.js'
import { customerType, saleCode } from './businessOperations.js'
import { sum } from './reportModel.js'
import { matchesWords } from './recordSearch.js'

export const ranges = [
  ['today','Hoy'], ['yesterday','Ayer'], ['this_week','Esta semana'],
  ['last_week','Semana pasada'], ['month','Este mes'], ['custom','Elegir fechas']
]

export function tradeRange(period, today, from, to) {
  if (period === 'custom') return {from, to}
  if (period === 'yesterday') return operationRange('today',shiftDate(today,-1))
  const dates = operationRange(period,today)
  return {from: dates.from, to: dates.to > today ? today : dates.to}
}

export function validRange({from,to}) {
  const valid = date => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && shiftDate(date,0) === date
  return valid(from) && valid(to) && from <= to && Date.parse(to)-Date.parse(from) <= 366 * 86400000
}

function lines(sale) {
  if (sale.items?.length) return sale.items
  return [{product_id:sale.product_id, product_name_snapshot:sale.product_name_snapshot,
    quantity:sale.quantity, line_cost_total:sale.product_cost}]
}

function delivered(sale, from, to) {
  if (sale.status !== 'delivered_paid' || !sale.delivered_at) return false
  const date = businessDate(sale.delivered_at)
  return date >= from && date <= to
}

// Keep the accounting result from Reportes. Never reconstruct historical cost from today's product.
export function profitData(report, sales) {
  const orders = sales.filter(s=>delivered(s, report.date_from, report.date_to)).map(s=>{
    const items = lines(s)
    return {
      id:s.id, code:saleCode(s), when:s.delivered_at, channel:customerType(s),
      goods:Number(s.product_sale_price), cost:Number(s.product_cost), commission:Number(s.reseller_commission),
      profit:Number(s.camaraza_net_profit), units:sum(items,'quantity'),
      products:items.map(i=>i.quantity+' × '+i.product_name_snapshot).join(' · '),
      missingCost:items.some(i=>!(Number(i.line_cost_total)>0))
    }
  })
  const goods = sum(orders,'goods'), cost = sum(orders,'cost'), commission = sum(orders,'commission')
  const operating = Number(report.operating_profit), expenses = Number(report.expenses)
  const net = Number(report.net_profit)
  if (orders.length !== Number(report.delivered_count) || sum(orders,'profit') !== operating ||
    goods-cost-commission !== operating || operating-expenses !== net) {
    throw new Error('Las ventas cambiaron mientras se calculaba la ganancia. Actualizá para ver el detalle.')
  }
  return {orders,goods,cost,commission,operating,expenses,net,units:sum(orders,'units'),
    missingCost:orders.filter(o=>o.missingCost).length}
}

function add(map,id,quantity) {
  map.set(id,(map.get(id) || 0) + Number(quantity))
}

// Allocate each receipt only once, to the last outstanding sales before it.
// Later sales are included for allocation even when viewing a historical interval.
export function restockData({from,to}, sales, products, movements, drafts) {
  const catalog = new Map(products.map(p=>[p.id,p]))
  const entries = new Map()
  const pending = new Map()
  for (const draft of drafts) {
    if (draft.status !== 'draft') continue
    for (const item of draft.items || []) add(pending,item.product_id,item.quantity)
  }
  for (const m of movements) {
    if (!['manual_entry','purchase_entry'].includes(m.movement_type) || !(m.quantity_delta>0)) continue
    if (!entries.has(m.product_id)) entries.set(m.product_id,[])
    entries.get(m.product_id).push({time:Date.parse(m.created_at),quantity:Number(m.quantity_delta)})
  }
  for (const rows of entries.values()) rows.sort((a,b)=>a.time-b.time)

  const received = new Map()
  const byProduct = new Map()
  const ordered = sales.filter(s=>delivered(s,from,'9999-12-31')).sort((a,b)=>Date.parse(b.delivered_at)-Date.parse(a.delivered_at))
  for (const sale of ordered) {
    const time = Date.parse(sale.delivered_at)
    const inRange = businessDate(time) <= to
    for (const item of lines(sale)) {
      const id = item.product_id
      const key = id || 'missing-'+sale.id+'-'+item.product_name_snapshot
      const qty = Number(item.quantity)
      const receipts = entries.get(id)
      while (receipts?.length && receipts.at(-1).time > time) add(received,id,receipts.pop().quantity)
      const replaced = Math.min(qty,received.get(id) || 0)
      add(received,id,-replaced)
      const planned = Math.min(qty-replaced,pending.get(id) || 0)
      add(pending,id,-planned)
      if (!inRange) continue
      if (!byProduct.has(key)) {
        const p = catalog.get(id)
        byProduct.set(key,{
          key,id, name:p?.name || item.product_name_snapshot, sku:p?.admin_details?.sku || item.product_sku_snapshot,
          image:p?.main_image_url,model:p?.model,barcode:p?.barcode,supplier:p?.supplier,
          available:p?.admin_details?.track_inventory === false ? null : p?.available_stock_quantity,
          cost:Number(p?.cost_price || 0), sold:0, replaced:0, planned:0, need:0,
          canOrder:Boolean(p && p.internal_status==='active')
        })
      }
      const row = byProduct.get(key)
      row.sold+=qty
      row.replaced+=replaced
      row.planned+=planned
      row.need+=qty-replaced-planned
    }
  }

  const groups = new Map()
  for (const row of byProduct.values()) {
    const id = row.supplier?.id || 'none'
    if (!groups.has(id)) groups.set(id,{id, name:row.supplier?.name || 'Sin proveedor',rows:[]})
    groups.get(id).rows.push(row)
  }
  return [...groups.values()].map(group=>({
    ...group, sold:sum(group.rows,'sold'), need:sum(group.rows,'need'),
    rows:group.rows.sort((a,b)=>b.need-a.need || b.sold-a.sold || a.name.localeCompare(b.name,'es'))
  })).sort((a,b)=>b.need-a.need || b.sold-a.sold || a.name.localeCompare(b.name,'es'))
}

export function filterRestock(groups, supplier, query, onlyNeeded) {
  return groups.filter(g=>!supplier || g.id===supplier).map(g=>({
    ...g,rows:g.rows.filter(r=>(!onlyNeeded || r.need>0) && matchesWords([g.name,r.name,r.sku,r.model,r.barcode].join(' '),query))
  })).filter(g=>g.rows.length)
}

export function purchasePrefill(group) {
  return {
    supplier_id:group.id==='none' ? '' : group.id,
    items:group.rows.filter(r=>r.canOrder && r.need>0).map(r=>({
      product_id:r.id, name:r.name, quantity:r.need, unit_cost:r.cost
    }))
  }
}

export function shoppingList(group) {
  return [group.name, ...group.rows.filter(r=>r.need>0).map(r=>
    r.need+' × '+r.name+(r.sku?' · '+r.sku:''))].join('\n')
}
