import { operationRpc } from './operationApi'

export const getFlexibleSale = (saleId = null) =>
  operationRpc('admin_flexible_sale', { p_id: saleId })

export async function saveFlexibleSale(key, body) {
  const result = await operationRpc('admin_save_flexible_sale', { p_key: key, p_body: body })
  if (result?.confirm?.length) {
    const error = new Error('Revisá estos avisos antes de seguir.')
    error.warnings = result.confirm
    throw error
  }
  if (!result?.id) throw new Error('No se pudo verificar el guardado. Reintentá sin cerrar el formulario.')
  window.dispatchEvent(new CustomEvent('camaraza:sale-saved', { detail: { id: result.id } }))
  return result
}
