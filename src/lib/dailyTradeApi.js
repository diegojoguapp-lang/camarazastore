import { supabase } from './supabase'
import { getBusinessReport } from './adminBusinessApi'
import { allPages } from './recordSearch'
import { businessDate, shiftDate } from './operationDates'
import { profitData, restockData } from './dailyTrade'

const midnight = date => date+' 00:00:00 America/Asuncion'
const itemFields = 'product_id,product_name_snapshot,product_sku_snapshot,quantity'
const orderFields = 'id,status,delivered_at,product_id,product_name_snapshot,quantity'

function deliveries({from,to},columns) {
  return allPages(supabase.from('sales').select(columns).eq('status','delivered_paid')
    .gte('delivered_at',midnight(from)).lt('delivered_at',midnight(shiftDate(to,1)))
    .order('delivered_at',{ascending:false}).order('id'))
}

export async function loadProfit(dates) {
  const [report,sales] = await Promise.all([
    getBusinessReport({...dates,period:'custom',details:false}),
    deliveries(dates,orderFields+',sale_number,is_wholesale,sale_type,product_sale_price,product_cost,reseller_commission,camaraza_net_profit,items:sale_items('+itemFields+',line_cost_total)')
  ])
  return profitData(report,sales)
}

async function catalogFor(ids) {
  const rows = []
  for (let i=0;i<ids.length;i+=80) {
    const {data,error} = await supabase.from('products')
      .select('id,name,model,barcode,internal_status,cost_price,main_image_url,available_stock_quantity,details:product_admin_details(sku,track_inventory,supplier:suppliers(id,name))')
      .in('id',ids.slice(i,i+80))
    if (error) throw error
    for (const row of data) {
      const details = Array.isArray(row.details) ? row.details[0] : row.details
      rows.push({...row,admin_details:details,supplier:details?.supplier})
    }
  }
  return rows
}

export async function loadRestock(dates) {
  // A receipt after the chosen date can already have replenished that day's sales.
  const end = businessDate()
  const [sales,entries,drafts] = await Promise.all([
    deliveries({from:dates.from,to:end},orderFields+',items:sale_items('+itemFields+')'),
    allPages(supabase.from('inventory_movements').select('id,product_id,created_at,movement_type,quantity_delta')
      .in('movement_type',['manual_entry','purchase_entry']).gte('created_at',midnight(dates.from))
      .lt('created_at',midnight(shiftDate(end,1))).order('created_at').order('id')),
    allPages(supabase.from('purchases').select('id,status,items:purchase_items(product_id,quantity)').eq('status','draft').order('id'))
  ])
  const ids = new Set()
  for (const sale of sales) {
    if (businessDate(sale.delivered_at)>dates.to) continue
    for (const item of sale.items?.length ? sale.items : [sale]) if (item.product_id) ids.add(item.product_id)
  }
  return restockData(dates,sales,await catalogFor([...ids]),entries,drafts)
}
