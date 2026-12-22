export const STORE_NAME = 'Camaraza Store'
export const STORE_ORIGIN = 'https://www.camarazastore.com'
export const STORE_SHORT_NAME = 'Camaraza'
// Public profiles listed on camarazareventa.com/redes, without tracking parameters.
export const STORE_PROFILES = {
  Instagram: 'https://www.instagram.com/camarazastore/',
  TikTok: 'https://www.tiktok.com/@camarazastore',
  Facebook: 'https://www.facebook.com/profile.php?id=61574247998753'
}
export const STORE_IDENTITY = {
  question: '¿Cuál es la página oficial de Camaraza?',
  answer: 'Nuestra tienda online en Paraguay es www.camarazastore.com. Si buscaste «Camarasa», el nombre de la tienda se escribe Camaraza Store, con z.'
}
const WARRANTY_COPY = '48 horas por falla de fábrica'
const DELIVERY_COPY = 'Envíos coordinados por WhatsApp'

export const STORE_COPY = {
  tagline: 'Electrónica, tecnología y más',
  delivery: 'Delivery a coordinar por WhatsApp',
  payment: 'Forma de pago a coordinar por WhatsApp',
  defaultWarranty: WARRANTY_COPY,
  trust: [
    { key: 'delivery', title: 'Delivery', text: DELIVERY_COPY },
    { key: 'warranty', title: 'Garantía', text: WARRANTY_COPY },
    { key: 'support', title: 'Atención directa', text: 'Consultanos por WhatsApp' }
  ]
}

export function getPublicProductUrl(slug) {
  return `${STORE_ORIGIN}/producto/${encodeURIComponent(String(slug || '').trim())}`
}

export function getPublicCategoryUrl(slug) {
  return `${STORE_ORIGIN}/categoria/${encodeURIComponent(String(slug || '').trim())}`
}
