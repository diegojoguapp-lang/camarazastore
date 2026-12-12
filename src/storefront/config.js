export const STORE_NAME = 'Camaraza Store'
export const STORE_ORIGIN = 'https://www.camarazastore.com'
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
