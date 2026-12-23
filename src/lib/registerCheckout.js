const gs = value => Number(value).toLocaleString('es-PY') + ' Gs.'

export function stockMessage(item) {
  if (item.available == null) return ''
  if (item.available <= 0) return 'Sin stock disponible'
  return item.available === 1 ? '1 disponible' : item.available + ' disponibles'
}

// Keep the reason next to the payment action and use it as the submission guard.
// The server still checks current stock, prices and pickup status under lock.
export function checkoutProblem(draft, { total, cash, bank, tender, confirmed, verifiedSeller }) {
  if (draft.channel === 'pickup') {
    if (!draft.pickup?.lines?.length) return 'Elegí un pedido para cobrar.'
    if (draft.pickup.waiting) return 'Falta marcar el pedido como preparado en Logística. Después, actualizá el pedido.'
    if (draft.pickup.personal && (!verifiedSeller || verifiedSeller !== draft.pickup.revision))
      return 'Verificá que retira el revendedor indicado.'
  } else {
    if (!draft.items.length) return 'Agregá un producto para cobrar.'
    if (draft.items.length > 100) return 'Podés cobrar hasta 100 productos distintos por venta.'
    for (const item of draft.items) {
      if (!Number.isInteger(item.qty) || item.qty < 1 || item.qty > 9999) return 'Revisá la cantidad de ' + item.name + '.'
      if (item.available != null && item.qty > item.available)
        return item.name + ' · ' + stockMessage(item) + '. ' + (item.available > 0 ? 'Reducí la cantidad.' : 'Quitá el producto.')
      if (!Number.isInteger(Number(item.price)) || Number(item.price) <= 0)
        return 'Ingresá el precio por unidad de ' + item.name + '.'
      if (draft.channel === 'reseller' && (!(item.base > 0) || Number(item.price) < item.base))
        return 'Revisá el precio de ' + item.name + '. El mínimo es ' + gs(item.base)
    }
    if (draft.channel === 'reseller' && !draft.seller?.id) return 'Elegí el revendedor.'
    if (draft.channel === 'reseller' && !draft.customer?.trim()) return 'Ingresá el nombre del cliente del revendedor.'
    if (draft.channel === 'wholesale' && !/^[^@\s]+@[^@\s]+$/.test(draft.buyer?.trim() || ''))
      return 'Ingresá el correo de la cuenta mayorista.'
  }
  if (!Number.isSafeInteger(total) || total <= 0 || total > 999999999999) return 'Revisá el total de la venta.'
  if (draft.method === 'mixed' && !(cash > 0 && bank > 0))
    return 'Ingresá una transferencia mayor a cero y menor al total, o elegí un solo medio de pago.'
  if (bank > 0 && !draft.payer?.trim()) return 'Ingresá el nombre del titular de la transferencia.'
  if (bank > 0 && !confirmed) return 'Marcá la confirmación cuando Administración verifique la transferencia.'
  if (!Number.isSafeInteger(tender) || tender < cash)
    return tender > 0 ? 'Falta recibir ' + gs(cash - tender) : 'Ingresá el efectivo recibido o tocá «Recibí el importe exacto».'
  return ''
}
