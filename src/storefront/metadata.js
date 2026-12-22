import { STORE_NAME, STORE_ORIGIN, STORE_SHORT_NAME, STORE_PROFILES, getPublicProductUrl, getPublicCategoryUrl } from './config.js'

const root = STORE_ORIGIN + '/'
const catalog = STORE_ORIGIN + '/productos'
const identity = { name: STORE_NAME, alternateName: STORE_SHORT_NAME, url: root }
const store = { '@type': 'OnlineStore', '@id': root + '#tienda', ...identity }
const site = { '@type': 'WebSite', '@id': root + '#sitio', ...identity, inLanguage: 'es-PY', publisher: { '@id': store['@id'] } }
const logo = root + 'favicon.png'
const categoryLabels = {
  'AUDIFONOS': 'Audífonos', 'AUTOS A CONTROL': 'Autos a control remoto', 'AUTOS A ESCALAS': 'Autos a escala',
  'PARA NIÑAS': 'Regalos para niñas',
  'INFORMATICA': 'Informática', 'MICROFONO': 'Micrófonos', 'P/AUTOS': 'Accesorios para autos', 'SONIDOS': 'Audio y sonido'
}

export function categoryLabel(name) {
  const text = String(name || '').trim()
  if (Object.hasOwn(categoryLabels, text)) return categoryLabels[text]
  return (text === text.toUpperCase() && text !== 'LEGO'
    ? text.charAt(0) + text.slice(1).toLowerCase() : text)
}

function imageUrl(value) {
  if (!value || !/^(https?:\/\/|\/[^/])/i.test(value)) return
  try {
    const url = new URL(value, root)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* Omit invalid images. */ }
}

function summary(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length <= 160 ? text : text.slice(0, 157).replace(/\s+\S*$/, '') + '…'
}

function breadcrumbs(items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [[STORE_NAME, root], ['Productos', catalog], ...items].map(([name, item], i) =>
      ({ '@type': 'ListItem', position: i + 1, name, item }))
  }
}

const homeDescription = 'Comprá en Camaraza Store, tu tienda online en Paraguay. Encontrá drones, juguetes, tecnología y artículos para el hogar con precios en guaraníes.'
export const homeSeo = {
  title: STORE_NAME + ' | Tecnología, juguetes y hogar en Paraguay',
  description: homeDescription,
  canonical: root, image: logo,
  graph: [{ ...store, logo, areaServed: 'Paraguay', description: homeDescription, sameAs: Object.values(STORE_PROFILES) }, site]
}

export function catalogSeo(category = null) {
  const label = category ? categoryLabel(category.name) : 'Catálogo de productos'
  const canonical = category ? getPublicCategoryUrl(category.slug) : catalog
  const description = category
    ? label + ' en Camaraza Store Paraguay. Compará precios en guaraníes, consultá la disponibilidad y hacé tu pedido por WhatsApp.'
    : 'Explorá el catálogo de Camaraza Store en Paraguay. Compará precios de tecnología, juguetes, herramientas y hogar, y armá tu pedido por WhatsApp.'
  return {
    title: label + ' en Paraguay | ' + STORE_NAME, description, canonical,
    image: imageUrl(category?.image_url) || logo,
    graph: [
      { '@type': 'CollectionPage', name: label, url: canonical, description, inLanguage: 'es-PY', isPartOf: { '@id': site['@id'] } },
      breadcrumbs(category ? [[label, canonical]] : [])
    ]
  }
}

export function productSeo(product) {
  const { name, slug, brand, model, public_description } = product
  const canonical = getPublicProductUrl(slug)
  // Variants can share the same supplier copy. Keep the model or capacity in the snippet.
  const details = summary(public_description)
  const description = details.toLowerCase().includes(name.toLowerCase())
    ? details
    : summary(name + ' en Paraguay. ' + (details || 'Consultá el precio y la disponibilidad por WhatsApp en Camaraza Store.'))
  const images = [...new Set([product.main_image_url, ...(product.gallery_images || []).map(i => i.image_url)].map(imageUrl).filter(Boolean))]
  const category = product.categories?.[0] || { name: product.category_name, slug: product.category_slug }
  const label = categoryLabel(category.name)
  const path = label && category.slug ? [[label, getPublicCategoryUrl(category.slug)]] : []
  const price = Number(product.retail_price)
  const available = product.track_inventory === false || Number(product.available_stock_quantity) >= 1
  const item = {
    '@type': 'Product', name, url: canonical, description: details || description,
    image: images.length ? images : undefined,
    category: label || undefined, brand: brand ? { '@type': 'Brand', name: brand } : undefined, model: model || undefined,
    offers: price > 0 && Number.isFinite(price) ? {
      '@type': 'Offer', url: canonical, price, priceCurrency: 'PYG',
      availability: 'https://schema.org/' + (available ? 'InStock' : 'OutOfStock'), seller: store
    } : undefined
  }
  return {
    title: name + ' | ' + STORE_NAME, description, canonical, image: images[0], type: 'product',
    graph: [item, breadcrumbs([...path, [name, canonical]])]
  }
}

export function unavailableSeo(title, canonical) {
  return { title: title + ' | ' + STORE_NAME, description: 'Volvé al catálogo de Camaraza Store para ver los productos disponibles.', canonical, noindex: true }
}

export function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Both the first response and client navigation use exactly the same public fields.
export function renderHead({ title, canonical, description, image, type, graph, noindex }) {
  const tags = [
    '<title data-store-seo>' + escapeHtml(title) + '</title>',
    '<link data-store-seo rel="canonical" href="' + escapeHtml(canonical) + '">'
  ]
  const values = {
    description, robots: noindex ? 'noindex,follow' : 'max-image-preview:large',
    'og:site_name': STORE_NAME, 'og:locale': 'es_PY', 'og:title': title, 'og:description': description,
    'og:url': canonical, 'og:type': type || 'website', 'og:image': image,
    'twitter:card': image && image !== logo ? 'summary_large_image' : 'summary',
    'twitter:title': title, 'twitter:description': description, 'twitter:image': image
  }
  for (const [key, value] of Object.entries(values)) {
    const attr = key.startsWith('og:') ? 'property' : 'name'
    if (value) tags.push('<meta data-store-seo ' + attr + '="' + key + '" content="' + escapeHtml(value) + '">')
  }
  if (graph) {
    const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')
    tags.push('<script data-store-seo type="application/ld+json">' + json + '</script>')
  }
  return tags.join('\n    ')
}
