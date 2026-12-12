import { supabase } from './supabase'
import { operationRpc } from './operationApi'
import { allPages } from './recordSearch'
import { operationRange, shiftDate } from './operationDates'
import { monthlyTrend } from './financeCharts'
import { dailySalesLedger } from './salesPace'

export const getMonthlyFinancePlan = month => operationRpc('admin_monthly_finance_plan', { p_month: month + '-01' })

export async function getMonthlySalesHistory(month) {
  const { from, to } = operationRange('month', month + '-01')
  const midnight = day => day + ' 00:00:00 America/Asuncion'
  return allPages(supabase.from('sales').select('id,delivered_at,total_collected,camaraza_net_profit,product_sale_price,quantity')
    .eq('status','delivered_paid').gte('delivered_at',midnight(from)).lt('delivered_at',midnight(shiftDate(to,1)))
    .order('delivered_at').order('id'))
}

export async function getFinanceMonth(month) {
  const [data,history] = await Promise.all([getMonthlyFinancePlan(month),getMonthlySalesHistory(month).catch(()=>null)])
  return {...data, trend:history && monthlyTrend(history,month,data.today),
    ledger:history && dailySalesLedger(history,data.entries,data.today)}
}

export function saveFinanceCommitment(month, item) {
  return operationRpc('admin_save_finance_plan_item', {
    p_month: month + '-01', p_key: item.item_key, p_revision: item.revision ?? null,
    p_name: item.name.trim(), p_amount: Number(item.amount),
    p_from: item.due_from ? Number(item.due_from) : null,
    p_by: item.due_by ? Number(item.due_by) : null
  })
}

export async function assignPlanPayment(entry, item) {
  const table = supabase.from('finance_plan_links')
  const key = { kind: entry.kind, entry_id: entry.id }
  const target = item && { item_key: item.item_key, item_from: item.from_month }
  let query
  if (!entry.item_key) query = table.insert({ ...key, ...target })
  else {
    query = item ? table.update(target) : table.delete()
    query = query.match({ ...key, item_key: entry.item_key })
  }
  const { error } = await query.select('entry_id').single()
  if (error) throw new Error('No se guardó la asignación. Actualizá los datos y volvé a intentar.')
}
