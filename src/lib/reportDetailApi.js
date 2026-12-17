import { supabase } from './supabase'
import { allPages } from './recordSearch'
import { shiftDate } from './operationDates'
import { operationRpc } from './operationApi'
import { cashDetail, salesDetail, sum } from './reportModel'

function periodRows(query, dateField, data) {
  return allPages(query
    .gte(dateField, data.date_from + ' 00:00:00 America/Asuncion')
    .lt(dateField, shiftDate(data.date_to,1) + ' 00:00:00 America/Asuncion')
    .order(dateField, {ascending:false}).order('id'))
}

export async function getSalesDetail(data, comparison = false) {
  const columns = 'delivered_at,total_collected,camaraza_net_profit'
  const query = supabase.from('sales')
    .select(comparison ? columns : columns + ',items:sale_items(product_id,line_commission_total)')
    .eq('status','delivered_paid')
  return salesDetail(data, await periodRows(query, 'delivered_at', data))
}

export async function getReportPhotos(products) {
  const ids = products.map(p=>p.id).filter(Boolean)
  const photos = new Map()
  for (let offset = 0; offset < ids.length; offset += 80) {
    const {data,error} = await supabase.from('products').select('id,model,main_image_url').in('id',ids.slice(offset, offset+80))
    if (error) break
    for (const photo of data || []) photos.set(photo.id,photo)
  }
  return photos
}

export async function getCashDetail(data, comparison = false) {
  const fields = 'occurred_at,direction,movement_type,amount,source_type'
  const query = supabase.from('admin_movement_details')
    .select(comparison ? fields : fields + ',id,account,description,sale_number,reference,source_id,movement_operator')
  return cashDetail(data, await periodRows(query,'occurred_at',data))
}

// Opening the next day gives the actual closing balance of the active accounts.
export async function openingBalance(date) {
  const accounts = await operationRpc('admin_cash_day_v2', {p_day:date})
  if (!accounts?.length || accounts.some(a => a.day_opening_balance == null)) return null
  return sum(accounts, 'day_opening_balance')
}
