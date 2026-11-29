import { supabase } from './supabase'

const BUCKET = 'product-images'

export const MAIN_IMAGE_CLEANUP_WARNING = {
  code: 'PRODUCT_MAIN_IMAGE_CLEANUP_FAILED',
  message: 'El producto ya se guardó, pero no se pudo confirmar la eliminación de la imagen principal anterior. Revisá el producto antes de volver a guardar.'
}

export const MAIN_IMAGE_CONFLICT = 'La imagen principal cambió desde que abriste el producto. Recargá la página antes de volver a editarla.'

export async function removeUnusedMainImage(previousUrl, currentUrl) {
  if (!previousUrl || previousUrl === currentUrl) return
  const bucket = supabase.storage.from(BUCKET)
  const prefix = bucket.getPublicUrl('').data.publicUrl
  if (!previousUrl.startsWith(prefix)) return
  const path = previousUrl.slice(prefix.length)
  if (path.length > 255 || !/^main\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(path)) return
  if (bucket.getPublicUrl(path).data.publicUrl !== previousUrl) return

  // Retirement prevents a reference being attached between this RPC and Storage.remove.
  const { data: status, error: prepareError } = await supabase.rpc('admin_prepare_main_image_cleanup', { p_path: path })
  if (prepareError) throw prepareError
  if (status === 'shared') return
  if (status !== 'retired') throw new Error('No se pudo confirmar que el archivo sea apto para eliminación.')
  const { data, error } = await bucket.remove([path])
  if (error) throw error
  if (!Array.isArray(data) || !data.some((object) => object.name === path)) {
    throw new Error('No se pudo confirmar la eliminación del archivo anterior.')
  }
}
