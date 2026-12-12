import { supabase, isSupabaseConfigured } from './supabase'
import { getCurrentSession } from './roles'
import { businessDate, shiftDate } from './operationDates'

function requireSupabase() {
  if (!isSupabaseConfigured) throw new Error('Supabase no esta configurado.')
}

export async function getCommissionWeek(week, resellerId) {
  requireSupabase()
  const {data, error} = await supabase.rpc('admin_commission_week', {p_week: week, p_reseller: resellerId || null})
  if (error) throw error
  return data
}

export async function payCommissionWeek({week, reseller, review, amount, account, method, reference}) {
  requireSupabase()
  const {data, error} = await supabase.rpc('admin_pay_weekly_commission', {
    p_week:week, p_reseller:reseller, p_review:review, p_expected:amount, p_account:account, p_method:method, p_reference:reference
  })
  if (error) throw error
  if (!data) throw new Error('No se pudo verificar el resultado del pago.')
  return data
}

async function currentUserId() {
  const session = await getCurrentSession()
  const userId = session?.user?.id
  if (!userId) throw new Error('Sesion no valida.')
  return userId
}

function toDateOnly(value) {
  return businessDate(value)
}

export async function getCommissionBatches() {
  requireSupabase()
  await ensureCommissionBatches()
  const { data, error } = await supabase
    .from('commission_batches')
    .select('*')
    .order('period_start', { ascending: false })
  if (error) throw error
  return data || []
}

export async function ensureCommissionBatches() {
  requireSupabase()
  const { error } = await supabase.rpc('admin_ensure_commission_batches')
  if (error && !String(error.message || '').includes('Could not find the function')) throw error
}

export async function createCommissionBatch(period, notes = '') {
  requireSupabase()
  const createdBy = await currentUserId()
  const payload = {
    period_start: toDateOnly(period.start),
    status: 'draft',
    created_by: createdBy,
    notes: notes.trim() || null
  }
  const { data, error } = await supabase.from('commission_batches').insert(payload).select('*').single()
  if (error?.code === '23505') {
    const existing = await supabase.from('commission_batches').select('*').eq('period_start',payload.period_start).single()
    if (existing.error) throw existing.error
    return existing.data
  }
  if (error) throw error
  return data
}

export async function updateCommissionBatchStatus(id, status) {
  requireSupabase()
  const { data, error } = await supabase
    .from('commission_batches')
    .update({ status })
    .eq('id', id)
    .select('*')
    .single()
  if (error) throw error
  return data
}

export async function getCommissionBatch(id) {
  requireSupabase()
  const { data, error } = await supabase
    .from('commission_batches')
    .select('*')
    .eq('id', id)
    .single()
  if (error) throw error
  return data
}

export async function getEligibleSalesForBatch(batch) {
  requireSupabase()
  const endExclusive = shiftDate(batch.period_end, 1)

  const { data, error } = await supabase
    .from('sales')
    .select(`
      id,
      reseller_id,
      product_name_snapshot,
      reseller_commission,
      delivered_at,
      commission_paid,
      reseller:profiles(id,reseller_code,full_name,email,city)
    `)
    .eq('status', 'delivered_paid')
    .eq('sale_type', 'reseller')
    .eq('commission_paid', false)
    .gte('delivered_at', `${batch.period_start}T00:00:00-03:00`)
    .lt('delivered_at', `${endExclusive}T00:00:00-03:00`)
    .order('delivered_at', { ascending: true })
  if (error) throw error
  return data || []
}

export async function getCommissionBatchOverview(batchId = null) {
  requireSupabase()
  const { data, error } = await supabase.rpc('admin_get_commission_batch_overview', {
    p_batch_id: batchId
  })
  if (error) throw error
  return data || []
}

export async function getCommissionBatchSales(batchId, resellerId) {
  requireSupabase()
  const { data, error } = await supabase.rpc('admin_get_commission_batch_sales', {
    p_batch_id: batchId,
    p_reseller_id: resellerId
  })
  if (error) throw error
  return data || []
}

export async function getResellerCommissionOverview(filters = {}) {
  requireSupabase()
  const { data, error } = await supabase.rpc('admin_get_reseller_commission_overview', {
    p_period: filters.period || 'this_week',
    p_date_from: filters.date_from || null,
    p_date_to: filters.date_to || null
  })
  if (error) throw error
  return data || []
}

export async function getResellerCommissionDetail(resellerId, filters = {}) {
  requireSupabase()
  const { data, error } = await supabase.rpc('admin_get_reseller_commission_detail', {
    p_reseller_id: resellerId,
    p_period: filters.period || 'this_week',
    p_date_from: filters.date_from || null,
    p_date_to: filters.date_to || null
  })
  if (error) throw error
  return data || []
}

export async function getSundayCommissionWarnings() {
  requireSupabase()
  const { data, error } = await supabase.rpc('admin_get_sunday_commission_warnings')
  if (error) throw error
  return data || []
}

export function groupSalesByReseller(sales = []) {
  const groups = new Map()
  sales.forEach((sale) => {
    const key = sale.reseller_id
    const current = groups.get(key) || {
      reseller: sale.reseller,
      reseller_id: key,
      sales: [],
      total: 0
    }
    current.sales.push(sale)
    current.total += Number(sale.reseller_commission || 0)
    groups.set(key, current)
  })
  return Array.from(groups.values())
}

export async function getBankAccountForReseller(resellerId) {
  requireSupabase()
  const { data, error } = await supabase
    .from('bank_accounts')
    .select('*')
    .eq('reseller_id', resellerId)
    .eq('is_primary', true)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function getPaymentsForBatch(batchId) {
  requireSupabase()
  const { data, error } = await supabase
    .from('commission_payments')
    .select('*,reseller:profiles(id,reseller_code,full_name,email)')
    .eq('batch_id', batchId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function getCommissionPayment(id) {
  requireSupabase()
  const { data, error } = await supabase
    .from('commission_payments')
    .select('*,batch:commission_batches(*),reseller:profiles(id,reseller_code,full_name,email,phone)')
    .eq('id', id)
    .single()
  if (error) throw error
  return data
}

export async function getPaymentItems(paymentId) {
  requireSupabase()
  const { data, error } = await supabase
    .from('commission_payment_items')
    .select('*,sale:sales(id,sale_number,product_name_snapshot,delivered_at,reseller_commission)')
    .eq('payment_id', paymentId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data || []
}

export async function getPaymentAdjustments(paymentId) {
  requireSupabase()
  const { data, error } = await supabase
    .from('commission_payment_adjustments')
    .select('*,adjustment:commission_adjustments(*)')
    .eq('payment_id', paymentId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data || []
}

export async function createCommissionPayment({ batchId, resellerId, sales, bankAccount, form }) {
  requireSupabase()
  const adjustments = Number(form.adjustments || 0)
  const discounts = Number(form.discounts || 0)
  const saleIds = sales.map((sale) => sale.id)

  if (!bankAccount) throw new Error('El revendedor no tiene cuenta bancaria cargada.')

  const { data: paymentId, error: createError } = await supabase.rpc('create_commission_payment', {
    p_batch_id: batchId,
    p_reseller_id: resellerId,
    p_sale_ids: saleIds,
    p_adjustments: adjustments,
    p_discounts: discounts,
    p_notes: form.notes?.trim() || null
  })
  if (createError) throw createError

  if (form.prepare_only) return getCommissionPayment(paymentId)

  return confirmCommissionPayment(paymentId, form)
}

export async function confirmCommissionPayment(paymentId, form) {
  requireSupabase()

  const { data: paidPaymentId, error: paidError } = await supabase.rpc('mark_commission_payment_paid', {
    p_payment_id: paymentId,
    p_payment_date: form.payment_date || toDateOnly(new Date()),
    p_payment_method: form.payment_method?.trim() || null,
    p_voucher_url: form.voucher_url?.trim() || null,
    p_voucher_number: form.voucher_number?.trim() || null,
    p_notes: form.notes?.trim() || null,
    p_financial_account_id: form.financial_account_id || null
  })
  if (paidError) {
    const error = new Error(`${paidError.message}. La liquidacion ${paymentId} sigue pendiente; completala desde su detalle.`)
    error.paymentId = paymentId
    throw error
  }

  return getCommissionPayment(paidPaymentId)
}

export async function createBulkCommissionPayments({ batchId, resellerIds, form }) {
  requireSupabase()
  const { data, error } = await supabase.rpc('admin_create_commission_payments_bulk', {
    p_batch_id: batchId,
    p_reseller_ids: resellerIds,
    p_payment_date: form.payment_date || toDateOnly(new Date()),
    p_payment_method: form.payment_method?.trim() || null,
    p_voucher_url: form.voucher_url?.trim() || null,
    p_voucher_number: form.voucher_number?.trim() || null,
    p_notes: form.notes?.trim() || null,
    p_financial_account_id: form.financial_account_id || null
  })
  if (error) throw error
  return data || []
}

export async function cancelCommissionPayment(id, notes = '') {
  requireSupabase()
  const { data: paymentId, error } = await supabase.rpc('cancel_commission_payment', {
    p_payment_id: id,
    p_notes: notes.trim() || null
  })
  if (error) throw error
  return getCommissionPayment(paymentId)
}
