import { allPages } from './recordSearch'
import { supabase, isSupabaseConfigured } from './supabase'
import { demoProduct, isLikelyImageUrl, slugify } from './utils'
import { MAIN_IMAGE_CLEANUP_WARNING, MAIN_IMAGE_CONFLICT, removeUnusedMainImage } from './productMainImageCleanup'

const BUCKET = 'product-images'
const PRODUCT_LIST_FIELDS = 'id,name,slug,category,internal_status,public_stock_status,wholesale_price,suggested_price,main_image_url,is_featured,sort_priority,created_at,available_stock_quantity'
const defaultHelpVideos = []

const defaultSocialLinks = {
  instagram: '',
  whatsapp: '',
  tiktok: '',
  facebook: ''
}

export async function getProducts({ includeHidden = false } = {}) {
  if (!isSupabaseConfigured) return [demoProduct]
  if (!includeHidden) {
    const { data, error } = await supabase.rpc('get_reseller_catalog')
    if (error) throw error
    return data || []
  }
  let query = supabase
    .from('products')
    .select(includeHidden ? '*' : PRODUCT_LIST_FIELDS)
    .order('sort_priority', { ascending: false })
    .order('created_at', { ascending: false })
  if (!includeHidden) query = query.eq('internal_status', 'active')
  const data = await allPages(query.order('id'))
  return data || []
}

export async function getProductBySlug(slug) {
  if (!isSupabaseConfigured) return slug === demoProduct.slug ? { product: demoProduct, images: [] } : null
  const { data, error } = await supabase.rpc('get_reseller_product', { p_slug: slug })
  if (error) throw error
  const product = Array.isArray(data) ? data[0] : data
  if (!product) return null
  const images = Array.isArray(product.images) ? product.images : []
  const cleanProduct = { ...product }
  delete cleanProduct.images
  return { product: cleanProduct, images }
}

export async function getProductById(id) {
  if (!isSupabaseConfigured) return { product: demoProduct, images: [] }
  const { data: product, error } = await supabase
    .from('products')
    .select('*')
    .eq('id', id)
    .single()
  if (error) throw error
  const { data: images, error: imageError } = await supabase
    .from('product_images')
    .select('*')
    .eq('product_id', id)
    .order('sort_order', { ascending: true })
  if (imageError) throw imageError
  return { product, images: images || [] }
}

export async function uploadImage(file, folder = 'products') {
  if (!file || !isSupabaseConfigured) return null
  const ext = file.name.split('.').pop()
  const filePath = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(filePath, file, {
    cacheControl: '3600',
    upsert: false
  })
  if (error) throw error
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(filePath)
  if (!data?.publicUrl) throw new Error('No se pudo generar la URL pública de la imagen.')
  return data.publicUrl
}

export async function createProduct(payload, imageFiles = []) {
  if (!isSupabaseConfigured) throw new Error('Supabase no está configurado.')
  const mainImage = imageFiles.main ? await uploadImage(imageFiles.main, 'main') : payload.main_image_url
  const productPayload = {
    ...payload,
    main_image_url: isLikelyImageUrl(mainImage) ? mainImage : null,
    slug: payload.slug || slugify(payload.name),
    updated_at: new Date().toISOString()
  }
  const { data, error } = await supabase.from('products').insert(productPayload).select().single()
  if (error) throw error
  if (imageFiles.gallery?.length) {
    const rows = []
    for (let index = 0; index < imageFiles.gallery.length; index += 1) {
      const url = await uploadImage(imageFiles.gallery[index], 'gallery')
      rows.push({ product_id: data.id, image_url: url, sort_order: index })
    }
    const { error: imageError } = await supabase.from('product_images').insert(rows)
    if (imageError) throw imageError
  }
  return data
}

export async function updateProduct(id, payload, imageFiles = [], imagesToDelete = [], imageReplacements = [], expectedMainImage) {
  if (!isSupabaseConfigured) throw new Error('Supabase no está configurado.')
  const changesMainImage = Boolean(imageFiles.main) || (Object.hasOwn(payload, 'main_image_url') &&
    (expectedMainImage === undefined || (payload.main_image_url || null) !== (expectedMainImage || null)))
  let previousMainImage = expectedMainImage
  if (changesMainImage && (expectedMainImage === undefined || imageFiles.main)) {
    const { data: previous, error } = await supabase.from('products').select('main_image_url').eq('id', id).single()
    if (error) throw error
    previousMainImage = previous.main_image_url
    if (expectedMainImage !== undefined && expectedMainImage !== previousMainImage) throw new Error(MAIN_IMAGE_CONFLICT)
  }
  let mainImage = payload.main_image_url
  if (imageFiles.main) {
    try {
      mainImage = await uploadImage(imageFiles.main, 'main')
    } catch {
      throw new Error('Error al reemplazar imagen')
    }
  }
  const productPayload = {
    ...payload,
    slug: payload.slug || slugify(payload.name),
    updated_at: new Date().toISOString()
  }
  if (changesMainImage) productPayload.main_image_url = isLikelyImageUrl(mainImage) ? mainImage : null
  else delete productPayload.main_image_url
  let query = supabase.from('products').update(productPayload).eq('id', id)
  if (changesMainImage) {
    query = previousMainImage === null ? query.is('main_image_url', null) : query.eq('main_image_url', previousMainImage)
  }
  const { data, error } = changesMainImage ? await query.select().maybeSingle() : await query.select().single()
  if (error) throw error
  if (!data && changesMainImage) throw new Error(MAIN_IMAGE_CONFLICT)
  let galleryError
  try {
    await updateProductGallery(id, imageFiles.gallery, imagesToDelete, imageReplacements)
  } catch (error) {
    galleryError = error
  }
  let cleanupWarning
  if (changesMainImage) {
    try {
      await removeUnusedMainImage(previousMainImage, data.main_image_url)
    } catch {
      cleanupWarning = MAIN_IMAGE_CLEANUP_WARNING
    }
  }
  if (galleryError) {
    if (!changesMainImage) throw galleryError
    const detail = cleanupWarning ? ' Tampoco se pudo confirmar la limpieza de la imagen anterior.' : ''
    const partial = new Error('Se guardó la imagen principal, pero la actualización de la galería quedó incompleta.' + detail + ' Volvé a abrir el producto para revisarlo.')
    partial.code = 'PRODUCT_GALLERY_PARTIAL_SAVE'
    throw partial
  }
  return cleanupWarning ? { ...data, mainImageCleanupWarning: cleanupWarning } : data
}

async function updateProductGallery(id, galleryFiles, imagesToDelete, imageReplacements) {
  if (imagesToDelete.length) {
    const { error: deleteError } = await supabase.from('product_images').delete().in('id', imagesToDelete)
    if (deleteError) throw deleteError
  }
  for (const replacement of imageReplacements) {
    try {
      const imageUrl = await uploadImage(replacement.file, 'gallery')
      const { error: replaceError } = await supabase
        .from('product_images')
        .update({ image_url: imageUrl })
        .eq('id', replacement.id)
        .eq('product_id', id)
      if (replaceError) throw replaceError
    } catch {
      throw new Error('Error al reemplazar imagen')
    }
  }
  if (galleryFiles?.length) {
    const { data: lastImages, error: orderError } = await supabase
      .from('product_images')
      .select('sort_order')
      .eq('product_id', id)
      .order('sort_order', { ascending: false, nullsFirst: false })
      .limit(1)
    if (orderError) throw orderError
    const nextOrder = Math.max(-1, lastImages?.[0]?.sort_order ?? -1) + 1
    if (nextOrder + galleryFiles.length - 1 > 2147483647) {
      throw new Error('No se pueden agregar más imágenes: se alcanzó el límite de orden de la galería.')
    }
    const rows = []
    for (let index = 0; index < galleryFiles.length; index += 1) {
      const url = await uploadImage(galleryFiles[index], 'gallery')
      rows.push({ product_id: id, image_url: url, sort_order: nextOrder + index })
    }
    const { error: imageError } = await supabase.from('product_images').insert(rows)
    if (imageError) throw imageError
  }
}

export async function updateProductStatus(id, status) {
  if (!isSupabaseConfigured) throw new Error('Supabase no está configurado.')
  const payload = {
    internal_status: status === 'sold_out' ? 'active' : status,
    public_stock_status: status === 'sold_out' ? 'agotado' : undefined,
    updated_at: new Date().toISOString()
  }
  Object.keys(payload).forEach((key) => payload[key] === undefined && delete payload[key])
  const { error } = await supabase.from('products').update(payload).eq('id', id)
  if (error) throw error
}

export async function deleteProduct(id) {
  if (!isSupabaseConfigured) throw new Error('Supabase no está configurado.')
  const { error } = await supabase.from('products').delete().eq('id', id)
  if (error) throw error
}

export async function getHelpVideos({ includeHidden = false } = {}) {
  if (!isSupabaseConfigured) return defaultHelpVideos
  const { data, error } = await supabase
    .from('help_videos')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false })
  if (error) {
    console.warn('No se pudieron cargar videos administrables:', error.message)
    return defaultHelpVideos
  }
  return (data || []).filter((video) => includeHidden || video.is_visible !== false)
}

export async function saveHelpVideo(payload) {
  if (!isSupabaseConfigured) throw new Error('Supabase no está configurado.')
  const clean = {
    title: payload.title?.trim(),
    video_url: payload.video_url?.trim(),
    duration: payload.duration?.trim() || null,
    thumbnail_url: payload.thumbnail_url?.trim() || null,
    is_visible: payload.is_visible !== false,
    sort_order: Number(payload.sort_order || 0),
    updated_at: new Date().toISOString()
  }
  if (!clean.title || !clean.video_url) throw new Error('Título y URL son obligatorios.')
  const query = payload.id
    ? supabase.from('help_videos').update(clean).eq('id', payload.id)
    : supabase.from('help_videos').insert(clean)
  const { error } = await query
  if (error) throw error
}

export async function deleteHelpVideo(id) {
  if (!isSupabaseConfigured) throw new Error('Supabase no está configurado.')
  const { error } = await supabase.from('help_videos').delete().eq('id', id)
  if (error) throw error
}

export async function getSocialLinks() {
  if (!isSupabaseConfigured) return defaultSocialLinks
  const { data, error } = await supabase.from('social_links').select('network,url')
  if (error) {
    console.warn('No se pudieron cargar redes administrables:', error.message)
    return defaultSocialLinks
  }
  return (data || []).reduce((acc, row) => ({ ...acc, [row.network]: row.url || '' }), defaultSocialLinks)
}

export async function saveSocialLinks(links) {
  if (!isSupabaseConfigured) throw new Error('Supabase no está configurado.')
  const rows = Object.entries(links).map(([network, url]) => ({
    network,
    url: url?.trim() || '',
    updated_at: new Date().toISOString()
  }))
  const { error } = await supabase.from('social_links').upsert(rows, { onConflict: 'network' })
  if (error) throw error
}
