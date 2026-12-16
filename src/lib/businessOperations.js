export function customerType(sale) {
  if (sale.is_wholesale || sale.sale_type === 'wholesale') return 'Mayorista'
  if (sale.sale_type === 'reseller') return 'Revendedor'
  return sale.sale_type === 'direct' ? 'Cliente final' : 'Sin clasificar'
}

export function canCollectPickup(sale) {
  return sale.fulfillment_type === 'pickup' && ['confirmed', 'preparing'].includes(sale.status) &&
    !sale.financial_income_movement_id && Number(sale.amount_received ?? 0) === 0 &&
    sale.payment_timing !== 'prepaid'
}

export const cancellationReasons = [
  ['customer_changed_mind', 'El cliente se arrepintió'],
  ['no_response', 'El cliente no respondió'],
  ['delivery', 'Problema con el envío'],
  ['price', 'Precio'],
  ['not_available', 'No estaba disponible'],
  ['order_error', 'Error en el pedido'],
  ['out_of_stock', 'Sin stock'],
  ['other', 'Otro']
]

export function cancellationLabel(reason) {
  return cancellationReasons.find(([code]) => code === reason)?.[1] || 'Sin motivo registrado'
}

export function saleCode(sale) {
  return sale?.sale_number ? `PED-${String(sale.sale_number).padStart(6, '0')}` : 'Pedido'
}

export function goalProgress(count, goal) {
  const delivered = Math.max(0, Number(count) || 0)
  const target = Number(goal)
  if (!Number.isFinite(target) || target <= 0) return { percent: 0, bar: 0, message: 'Meta sin configurar' }
  const percent = Math.round(delivered / target * 100)
  return {
    percent,
    bar: Math.min(percent, 100),
    message: delivered > target ? `Meta superada · ${percent}%` : delivered === target
      ? 'Meta diaria cumplida' : `Faltan ${target - delivered} pedidos para cumplir la meta de hoy.`
  }
}
