import { customerWhatsApp, orderCode } from './operationDates.js'
import { matchesWords } from './recordSearch.js'
import { cancellationReasons, customerType } from './businessOperations.js'

export const groups = {
  all: 'Todos', pending: 'Pendientes', coordinate: 'Por coordinar', pickup: 'Para retirar',
  route: 'En reparto', done: 'Entregados', cancelled: 'Cancelados'
}

export function orderGroup(sale) {
  if (sale.status === 'cancelled') return 'cancelled'
  if (['delivered_paid', 'delivered_pending'].includes(sale.status)) return 'done'
  if (sale.status === 'returned') return 'cancelled'
  if (sale.status === 'out_for_delivery') return 'route'
  return sale.fulfillment_type === 'pickup' ? 'pickup' : 'coordinate'
}

export function matchesGroup(sale, key) {
  if (key === 'all') return true
  if (key === 'pending') return ['pending_contact', 'confirmed', 'preparing', 'out_for_delivery', 'failed_delivery'].includes(sale.status)
  return orderGroup(sale) === key
}

export const missedPickup = 'No pasó a retirar el pedido'

export function dailyCancellation(sale, reason, note) {
  if (!matchesGroup(sale, 'pending')) return null
  const detail = note.trim()
  // El informe agrupa los motivos libres en «Otro» y el pedido conserva el detalle.
  if (reason === 'missed_pickup' && sale.fulfillment_type === 'pickup') {
    return { cancellation_reason: 'other', notes: [missedPickup, detail].filter(Boolean).join('. ') }
  }
  if (!cancellationReasons.some(([code]) => code === reason) || (reason === 'other' && !detail)) return null
  return { cancellation_reason: reason, notes: detail }
}

export function orderAmounts(sale) {
  const total = Number(sale.total_collected || 0)
  if (['cancelled','returned'].includes(sale.status)) return { total, received: 0, due: 0, label: sale.amount_received > 0 ? 'Revisar reintegro' : 'Anulado' }
  // El efectivo entregado antes del vuelto y las transferencias mixtas no son anticipos.
  const received = sale.status === 'delivered_paid' || (!sale.flex_financial && sale.financial_income_movement_id)
    ? total : Math.min(total, Math.max(0, Number(sale.amount_received || 0)))
  const due = total - received
  return { total, received, due, label: !due ? 'Cobrado' : received ? 'Con anticipo' : 'Pendiente' }
}

export function dayTotals(rows) {
  const result = { count: 0, done: 0, total: 0, received: 0, due: 0 }
  for (const sale of rows) {
    if (['cancelled','returned'].includes(sale.status)) continue
    result.count++
    if (orderGroup(sale) === 'done') result.done++
    const { total, received, due } = orderAmounts(sale)
    result.total += total
    result.received += received
    result.due += due
  }
  return result
}

export const customerName = sale => sale.customer_name_snapshot || sale.customer?.full_name || 'Cliente'
export const customerPhone = sale => sale.customer_phone_snapshot || sale.customer?.phone || ''

export function orderCustomerLabel(sale, includeCode = false) {
  const type = customerType(sale)
  if (type !== 'Revendedor') return type
  const name = sale.reseller?.full_name?.trim()
  const code = sale.reseller?.reseller_code?.trim()
  const seller = name && code && includeCode ? name + ' (' + code + ')' : name || code || 'Sin identificar'
  return type + ' · ' + seller
}

export function filterOrders(rows, filter, descending) {
  const term = filter.trim().replace(/^#/, '').replace(/(\d)[()-](?=\d)/g, '$1').replace(/^\+(?=\d)/, '')
  const result = term ? rows.filter(sale => {
    const phone = customerPhone(sale)
    const digits = phone.replace(/\D/g, '')
    const local = customerWhatsApp(phone)?.slice(-9)
    return matchesWords([
      orderCode(sale), customerName(sale), phone, digits, local && '0' + local, local && '595' + local,
      orderCustomerLabel(sale, true), sale.delivery_city, sale.product_name_snapshot,
      ...(sale.items || []).map(item => item.product_name_snapshot)
    ].join(' '), term)
  }) : [...rows]
  // La consulta ya está ordenada por created_at e id para todas las páginas.
  return descending ? result.reverse() : result
}
