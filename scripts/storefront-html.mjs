import { STORE_NAME, STORE_ORIGIN, STORE_IDENTITY, STORE_PROFILES, getPublicCategoryUrl, getPublicProductUrl } from '../src/storefront/config.js'
import { homeSeo, catalogSeo, categoryLabel, escapeHtml, productSeo, renderHead, unavailableSeo } from '../src/storefront/metadata.js'

const catalogUrl = STORE_ORIGIN + '/productos'
const isProduct = p => p.slug && p.name && Number(p.retail_price) > 0
const isCategory = c => c.slug && c.slug !== 'todos' && c.name && c.is_active !== false && Number(c.product_count) > 0

export function sitemap(products, categories) {
  const urls = new Set([STORE_ORIGIN + '/', catalogUrl])
  for (const c of categories.filter(isCategory)) urls.add(getPublicCategoryUrl(c.slug))
  for (const p of products.filter(isProduct)) urls.add(getPublicProductUrl(p.slug))
  const entries = [...urls].map(url => '<url><loc>' + escapeHtml(url) + '</loc></url>')
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...entries, '</urlset>'].join('\n')
}

const link = (url, label) => '<a href="' + escapeHtml(url) + '">' + escapeHtml(label) + '</a>'
const money = price => new Intl.NumberFormat('es-PY').format(Number(price)) + ' Gs.'

// Keep Vite's hashed assets intact. Replace only our head and initial public content.
function documentHtml(template, seo, content) {
  const body = '<main class="sf-main sf-initial">' + content + '</main>'
  return template
    .replace(/<!--store-head-->[\s\S]*?<!--\/store-head-->/, () => '<!--store-head-->' + renderHead(seo) + '<!--/store-head-->')
    .replace(/<!--store-body-->[\s\S]*?<!--\/store-body-->/, () => '<!--store-body-->' + body + '<!--/store-body-->')
}

export function homeHtml(template, categories = []) {
  const links = categories.filter(isCategory).map(c => link(getPublicCategoryUrl(c.slug), categoryLabel(c.name)))
  const profiles = Object.entries(STORE_PROFILES).map(([name, url]) => link(url, name))
  return documentHtml(template, homeSeo,
    '<h1>' + escapeHtml(STORE_NAME) + '</h1><p>' + escapeHtml(homeSeo.description) + '</p>' +
    '<nav class="sf-subcategories">' + [link(catalogUrl, 'Ver todos los productos'), ...links].join(' ') + '</nav>' +
    '<div class="sf-official"><details><summary>' + escapeHtml(STORE_IDENTITY.question) + '</summary><p>' +
    escapeHtml(STORE_IDENTITY.answer) + '</p></details><nav aria-label="Redes oficiales">' + profiles.join(' ') + '</nav></div>')
}

export function catalogHtml(template, category, products, filtered) {
  const seo = catalogSeo(category)
  const title = category ? categoryLabel(category.name) : 'Todos los productos'
  const links = products.filter(isProduct).map(p =>
    '<li>' + link(getPublicProductUrl(p.slug), p.name) + ' · ' + money(p.retail_price) + '</li>')
  if (filtered) {
    seo.noindex = true
    seo.graph = null
  }
  return documentHtml(template, seo, link(STORE_ORIGIN + '/', STORE_NAME) + '<h1>' + escapeHtml(title) + '</h1>' +
    (filtered ? link(catalogUrl, 'Volver al catálogo') : '<ul>' + links.join('') + '</ul>'))
}

export function productHtml(template, product) {
  const seo = productSeo(product)
  const image = seo.image ? '<img width="420" height="420" src="' + escapeHtml(seo.image) + '" alt="' + escapeHtml(product.name) + '">' : ''
  const stock = product.track_inventory === false || Number(product.available_stock_quantity) > 0 ? '' : ' · Sin stock'
  const category = product.categories?.[0]
  const crumbs = [link(STORE_ORIGIN + '/', STORE_NAME), link(catalogUrl, 'Productos')]
  if (category?.slug) crumbs.push(link(getPublicCategoryUrl(category.slug), categoryLabel(category.name)))
  return documentHtml(template, seo, '<nav>' + crumbs.join(' / ') + '</nav><div class="sf-product-layout">' + image +
    '<section><h1>' + escapeHtml(product.name) + '</h1><strong class="sf-detail-price">' + money(product.retail_price) + stock +
    '</strong><p>' + escapeHtml(product.public_description || seo.description) + '</p></section></div>')
}

export function messageHtml(template, title, canonical) {
  const seo = unavailableSeo(title, canonical)
  return documentHtml(template, seo, '<h1>' + escapeHtml(title) + '</h1>' + link(catalogUrl, 'Ver el catálogo'))
}
