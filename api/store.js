import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { STORE_ORIGIN, getPublicCategoryUrl, getPublicProductUrl } from '../src/storefront/config.js'
import { catalogHtml, messageHtml, productHtml, sitemap } from '../scripts/storefront-html.mjs'
import { publicRetail } from '../scripts/storefront-public.mjs'

const catalogUrl = STORE_ORIGIN + '/productos'

function send(body, status = 200, xml = false) {
  const headers = {
    'Content-Type': (xml ? 'application/xml' : 'text/html') + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }
  if (status === 200) headers['Vercel-CDN-Cache-Control'] = xml ? 'public, s-maxage=300' : 'public, s-maxage=60'
  if (status === 503) headers['Retry-After'] = '60'
  if (status === 404) headers['X-Robots-Tag'] = 'noindex'
  return new Response(body, { status, headers })
}

export async function renderStore(request, template, retail = publicRetail) {
  const { pathname, searchParams } = new URL(request.url)
  const [, path, segment] = pathname.split('/')
  const route = path === 'api' ? searchParams.get('section') : path
  const filtered = ['vista', 'buscar', 'regalo'].some(key => searchParams.has(key))
  let canonical = catalogUrl
  try {
    if (route === 'sitemap.xml') {
      const [products, categories] = await Promise.all([retail('catalog'), retail('categories')])
      return send(sitemap(products, categories), 200, true)
    }
    if (route === 'productos') {
      return send(catalogHtml(template, null, filtered ? [] : await retail('catalog'), filtered))
    }
    let slug
    try { slug = path === 'api' ? searchParams.get('slug') : decodeURIComponent(segment || '') } catch { slug = '' }
    if (!slug || slug.length > 300 || /[/?#\\\s]/.test(slug) || /^\.{1,2}$/.test(slug)) return send('Enlace no válido', 404)
    if (route === 'producto') {
      canonical = getPublicProductUrl(slug)
      const item = (await retail('product', { p_slug: slug }))?.product
      if (!item || item.slug !== slug || !item.name || !(Number(item.retail_price) > 0)) {
        return send(messageHtml(template, 'Producto no disponible', canonical), 404)
      }
      return send(productHtml(template, item))
    }
    if (route === 'categoria') {
      if (slug === 'todos') return Response.redirect(catalogUrl, 308)
      canonical = getPublicCategoryUrl(slug)
      const [categories, products] = await Promise.all([retail('categories'), retail('catalog', { p_category_slug: slug })])
      const category = categories.find(c => c.slug === slug && c.is_active !== false)
      if (!category) return send(messageHtml(template, 'Categoría no disponible', canonical), 404)
      return send(catalogHtml(template, category, products, filtered || !products.length))
    }
    return send('Página no encontrada', 404)
  } catch {
    // Preserve the React app on temporary failures, and ask crawlers to retry.
    console.error('No se pudo consultar el catálogo público para la página solicitada.')
    return send(route === 'sitemap.xml' ? '' : messageHtml(template, 'Catálogo temporalmente no disponible', canonical), 503)
  }
}

async function loadTemplate() {
  const html = await readFile(join(process.cwd(), 'dist-store/index.html'), 'utf8').catch(() => '')
  if (html.includes('<!--store-head-->')) return html
  // Some build environments package functions before Vite writes its output.
  const res = await fetch(STORE_ORIGIN + '/index.html', { signal: AbortSignal.timeout(4000) })
  const fallback = await res.text()
  if (!res.ok || !fallback.includes('<!--store-head-->')) throw new Error('Missing storefront template')
  return fallback
}

export async function GET(request) {
  if (new URL(request.url).hostname !== new URL(STORE_ORIGIN).hostname) return send('Página no encontrada', 404)
  try {
    return await renderStore(request, await loadTemplate())
  } catch {
    console.error('No se pudo cargar la plantilla de la tienda.')
    return send('Tienda temporalmente no disponible', 503)
  }
}

export const HEAD = GET
