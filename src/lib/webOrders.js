import { operationError, operationRpc } from './operationApi'
import { supabase } from './supabase'

export function webOrderOptions(action, data = {}) {
  return operationRpc('web_order_options', { p_action: action, p_data: data })
}

// A reload following a lost response may still carry a request from the pickup-only desk.
export async function submitWebOrder(request) {
  const { p_request, p_payload, seller } = request
  const result = p_payload
    ? await supabase.rpc('web_save_order', { p_request, p_payload })
    : seller
      ? await supabase.rpc('web_create_resale', {
        p_request, p_name: request.p_name, p_phone: request.p_phone, p_reseller: seller.id,
        p_items: request.p_items.map(({ id, qty, base, price }) => ({ id, qty, base, price })),
      })
      : await supabase.rpc('web_create_pickup', request)
  if (result.error) {
    const error = operationError(result.error)
    error.rejected = /^[A-Z0-9]{5}$/.test(result.error.code || '')
    throw error
  }
  if (!result.data) throw new Error('No llegó el número de pedido.')
  return result.data
}
