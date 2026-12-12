import { supabase, isSupabaseConfigured } from './supabase'

function requireSupabase() {
  if (!isSupabaseConfigured) throw new Error('Supabase no esta configurado.')
}

export async function getAdminDashboard() {
  requireSupabase()
  const [dashboardResult, financeResult] = await Promise.all([
    supabase.rpc('get_admin_dashboard'),
    getOptionalFinanceDashboard()
  ])
  const { data, error } = dashboardResult
  if (error) throw error
  return { ...(data || {}), ...(financeResult.data || {}) }
}

async function getOptionalFinanceDashboard() {
  try {
    const result = await supabase.rpc('get_admin_finance_dashboard')
    return result?.error ? { data: {}, error: result.error } : result
  } catch (error) {
    return { data: {}, error }
  }
}

export async function adminGlobalSearch(term) {
  requireSupabase()
  const clean = String(term || '').trim()
  if (clean.length < 2) return []
  let { data, error } = await supabase.rpc('admin_catalog_search', { p_term: clean })
  if (['PGRST202','42883'].includes(error?.code)) {
    ;({data,error}=await supabase.rpc('admin_business_search',{p_term:clean}))
  }
  if (error) throw error
  const rows = (data || []).filter((row,i,all)=>all.findIndex(r=>r.result_id===row.result_id&&r.result_type===row.result_type)===i)
  const ticket = clean.match(/^ticket\s*#?\s*(\d{1,12})$/i)
  if (ticket) {
    const receipts = await supabase.rpc('pos_receipts', {p_number:Number(ticket[1])})
    if (receipts.error) throw receipts.error
    if (!receipts.data?.length) return rows
    const sale = await supabase.from('sales').select('id,sale_number,product_name_snapshot').eq('sale_number', Number(ticket[1])).maybeSingle()
    if (sale.error) throw sale.error
    if (sale.data) return [{result_type:'venta', result_id:sale.data.id, title:'Ticket n.º ' + sale.data.sale_number, subtitle:sale.data.product_name_snapshot, path:'/admin/ventas/' + sale.data.id}, ...rows.filter(row => row.result_id !== sale.data.id)]
  }
  if (rows.some(row=>row.photo!==undefined))return rows
  if (!/^[\w.-]{2,64}$/.test(clean)) return rows
  const [barcodes, skus] = await Promise.all([
    supabase.from('products').select('id,name,barcode').eq('barcode', clean).limit(4),
    supabase.from('product_admin_details').select('sku,product:products(id,name)').eq('sku', clean).limit(4)
  ])
  const exact = [...(barcodes.data || []).map(item => ({...item,code:item.barcode})), ...(skus.data || []).filter(item=>item.product).map(item=>({...item.product,code:item.sku}))]
  const seen = new Set()
  return [...exact.map(item => ({result_type:'producto',result_id:item.id,title:item.name,subtitle:item.code,path:'/admin/productos/' + item.id + '/editar'})),...rows].filter(row => {
    const key = row.result_type + row.result_id
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
