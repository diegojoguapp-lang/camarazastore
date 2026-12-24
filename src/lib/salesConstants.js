export const SALE_STATUSES = [
  'pending_contact',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered_paid',
  'delivered_pending',
  'cancelled',
  'failed_delivery',
  'returned'
]

export const SALE_STATUS_LABELS = {
  pending_contact: 'Pendiente de coordinacion',
  confirmed: 'Coordinado',
  preparing: 'Preparando pedido',
  out_for_delivery: 'Pedido en camino',
  delivered_paid: 'Entregado y cobrado',
  delivered_pending: 'Entregado · saldo pendiente',
  cancelled: 'Cancelado',
  failed_delivery: 'Entrega fallida',
  returned: 'Devuelto'
}

export function flexStatusLabels(sale) {
  if (!sale?.flex_commercial) return []
  return [
    { pending: 'Pendiente', confirmed: 'Confirmado', sold: 'Vendido', cancelled: 'Cancelado' }[sale.flex_commercial],
    { unprepared: 'Sin preparar', prepared: 'Preparado', assigned: 'Asignado', in_transit: 'En camino',
      delivered: 'Entregado', returned: 'Devuelto' }[sale.flex_logistics],
    { pending: 'Pendiente de pago', partial: 'Pago parcial', paid: 'Pagado', refunded: 'Reembolsado',
      credit: 'Saldo a favor' }[sale.flex_financial],
  ].filter(Boolean)
}

export const COMMISSION_ESTIMATED_STATUSES = ['confirmed', 'preparing', 'out_for_delivery', 'delivered_pending']
export const COMMISSION_CONFIRMED_STATUS = 'delivered_paid'

export const PAYMENT_METHOD_LABELS = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  qr: 'QR',
  other: 'Otro',
  card: 'Tarjeta'
}

export const PAYMENT_TIMING_LABELS = {
  on_delivery: 'Contra entrega',
  prepaid: 'Paga antes de enviar'
}

export const FULFILLMENT_TYPE_LABELS = {
  delivery: 'Delivery',
  shipping: 'Encomienda',
  transportadora: 'Encomienda',
  pickup: 'Pasa a buscar'
}

export function saleStatusLabel(status) {
  return SALE_STATUS_LABELS[status] || status || '-'
}

export function paymentMethodLabel(method) {
  return PAYMENT_METHOD_LABELS[method] || method || '-'
}

export function paymentTimingLabel(timing) {
  return PAYMENT_TIMING_LABELS[timing] || timing || '-'
}

export function fulfillmentTypeLabel(type) {
  return FULFILLMENT_TYPE_LABELS[type] || type || '-'
}

export function calculateSaleTotals(values) {
  const productSalePrice = Number(values.product_sale_price || 0)
  const productCost = Number(values.product_cost || 0)
  const deliveryCharged = Number(values.delivery_charged || 0)
  const resellerCommission = Number(values.reseller_commission || 0)

  return {
    total_collected: productSalePrice + deliveryCharged,
    camaraza_net_profit: productSalePrice - productCost - resellerCommission
  }
}
