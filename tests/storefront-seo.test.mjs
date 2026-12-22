import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { renderStore, GET } from '../api/store.js'
import { homeHtml, sitemap } from '../scripts/storefront-html.mjs'
import { productSeo, renderHead } from '../src/storefront/metadata.js'
import { STORE_ORIGIN as origin } from '../src/storefront/config.js'

const category = { slug: 'audifonos', name: 'AUDIFONOS', product_count: 2 }
const product = {
  name: 'Auriculares A & B', slug: 'auriculares', retail_price: 189000, public_description: 'Modelo con micrófono.',
  categories: [category], main_image_url: '/media/productos/test.jpg', available_stock_quantity: 0,
  cost_price: 'COSTO_INTERNO', supplier_id: 'PROVEEDOR_INTERNO', wholesale_price: 'MAYORISTA_INTERNO'
}
const home = homeHtml(await readFile('storefront.html', 'utf8'), [category])
const publicData = async (method, args) => {
  if (method === 'categories') return [category]
  if (method === 'catalog') return [product]
  if (method === 'product') return args.p_slug === product.slug ? { product } : null
  throw new Error('Unexpected request')
}
const get = (path, load = publicData) => renderStore(new Request(origin + path), home, load)
function graph(html) {
  assert.equal(html.match(/application\/ld\+json/g)?.length, 1)
  return JSON.parse(html.match(/application\/ld\+json">([^<]*)<\/script>/)[1])['@graph']
}

test('portada en español de Paraguay con identidad de tienda y enlaces rastreables', () => {
  assert.match(home, /lang="es-PY"/)
  assert.deepEqual(graph(home).map(node => node['@type']), ['OnlineStore', 'WebSite'])
  assert.ok(home.includes('href="' + origin + '/categoria/audifonos">Audífonos'))
  assert.ok(home.includes('href="' + origin + '/productos"'))
})

test('Camaraza identifica a la tienda y al sitio, y la otra grafía solo se aclara en el contenido de inicio', async () => {
  const [store, site] = graph(home)
  for (const entity of [store, site]) {
    assert.equal(entity.name, 'Camaraza Store')
    assert.equal(entity.alternateName, 'Camaraza')
    assert.equal(entity.url, origin + '/')
  }
  assert.equal(site.publisher['@id'], store['@id'])
  assert.match(home, /<h1>Camaraza Store<\/h1>/)
  assert.match(home, /<title[^>]*>Camaraza Store \|/)
  assert.match(home, /<details>[\s\S]*Camarasa[\s\S]*Camaraza Store, con z[\s\S]*<\/details>/)
  assert.doesNotMatch(home.split('</head>')[0], /Camarasa/)
  assert.equal(store.sameAs.length, 3)
  for (const url of store.sameAs) {
    assert.ok(home.includes('href="' + url + '"'))
    assert.equal(new URL(url).protocol, 'https:')
  }
  for (const path of ['/productos', '/categoria/audifonos', '/producto/auriculares']) {
    const page = await (await get(path)).text()
    assert.doesNotMatch(page, /Camarasa|class="sf-official"/)
    assert.equal(page.match(/<h1>/g)?.length, 1)
  }
})

test('sitemap incluye publicados, incluso agotados, sin duplicados, vacíos ni datos privados', async () => {
  const res = await get('/sitemap.xml')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('Content-Type'), /application\/xml/)
  const xml = await res.text()
  assert.equal(xml.match(/<loc>/g).length, 4)
  assert.ok(xml.includes(origin + '/producto/auriculares</loc>'))
  assert.equal(xml, sitemap([product, product, { ...product, slug: 'gratis', retail_price: 0 }],
    [category, { ...category, slug: 'vacio', product_count: 0 }, { ...category, slug: 'oculto', is_active: false }]))
  assert.doesNotMatch(xml, /INTERNO/)
  assert.match(sitemap([{ ...product, slug: 'niño & co' }], []), /ni%C3%B1o%20%26%20co/)
})

test('catálogo y categoría contienen enlaces, precios y una sola URL canónica sin ejecutar JS', async () => {
  for (const path of ['/productos', '/categoria/audifonos']) {
    const res = await get(path)
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.equal(graph(html)[0]['@type'], 'CollectionPage')
    assert.equal(html.match(/rel="canonical"/g).length, 1)
    assert.ok(html.includes('rel="canonical" href="' + origin + path + '"'))
    assert.ok(html.includes('href="' + origin + '/producto/auriculares"'))
    assert.ok(html.includes('189.000 Gs.'))
    assert.doesNotMatch(html, /INTERNO|noindex/)
  }
  assert.equal((await get('/categoria/todos')).status, 308)
})

test('ficha inicial, URL reescrita y navegación usan los mismos metadatos públicos', async () => {
  for (const path of ['/producto/auriculares?utm_source=whatsapp', '/api/store?section=producto&slug=auriculares']) {
    const html = await (await get(path)).text()
    assert.ok(html.includes(renderHead(productSeo(product))))
    const [item, crumbs] = graph(html)
    assert.equal(item['@type'], 'Product')
    assert.equal(item.offers.price, 189000)
    assert.equal(item.offers.priceCurrency, 'PYG')
    assert.equal(item.offers.availability, 'https://schema.org/OutOfStock')
    assert.equal(item.image[0], origin + product.main_image_url)
    assert.equal(crumbs.itemListElement.at(-1).item, origin + '/producto/auriculares')
    assert.equal(crumbs.itemListElement[2].name, 'Audífonos')
    assert.match(html, /<h1>Auriculares A &amp; B<\/h1>/)
    assert.doesNotMatch(html, /INTERNO|utm_source|noindex/)
  }
  for (const option of [{ available_stock_quantity: 1 }, { track_inventory: false }]) {
    assert.equal(productSeo({ ...product, ...option }).graph[0].offers.availability, 'https://schema.org/InStock')
  }
})

test('cada modelo conserva su identidad aunque las fichas compartan descripción', () => {
  const a = productSeo({ ...product, name: 'Pendrive 16 GB' })
  const b = productSeo({ ...product, name: 'Pendrive 32 GB' })
  assert.notEqual(a.description, b.description)
  assert.match(b.description, /32 GB/)
  const text = 'Pendrive 32 GB con conexión USB.'
  assert.equal(productSeo({ ...product, name: 'PENDRIVE 32 GB', public_description: text }).description, text)
  assert.ok(productSeo({ ...product, public_description: 'Detalles '.repeat(40) }).description.length <= 160)
})

test('los textos del producto no pueden inyectar etiquetas ni cerrar el JSON', async () => {
  const name = 'Prueba </script><script>alert(1)</script> "$&"'
  const html = await (await get('/producto/auriculares', async () => ({ product: { ...product, name, public_description: name, main_image_url: 'javascript:alert(1)' } }))).text()
  assert.doesNotMatch(html, /<script>alert|javascript:alert|og:image/)
  assert.equal(graph(html)[0].name, name)
  assert.equal(html.match(/<title /g).length, 1)
})

test('búsqueda, favoritos, recientes y regalos no se indexan ni exponen datos personales', async () => {
  for (const query of ['vista=favoritos', 'vista=recientes', 'regalo=peques', 'buscar=prueba-privada']) {
    const html = await (await get('/productos?' + query)).text()
    assert.match(html, /noindex,follow/)
    assert.doesNotMatch(html, /prueba-privada|application\/ld\+json/)
  }
})

test('productos y categorías inexistentes devuelven 404, errores transitorios devuelven 503', async () => {
  for (const path of ['/producto/inexistente', '/categoria/inexistente']) {
    const res = await get(path)
    assert.equal(res.status, 404)
    assert.match(await res.text(), /noindex/)
  }
  const failure = await get('/sitemap.xml', async () => { throw new Error('información interna') })
  assert.equal(failure.status, 503)
  assert.equal(await failure.text(), '')
  assert.ok(failure.headers.has('Retry-After'))
})

test('la función y las rutas de la tienda no sustituyen el sitio de reventa', async () => {
  const { rewrites } = JSON.parse(await readFile('vercel.json', 'utf8'))
  for (const route of rewrites.filter(r => r.destination.startsWith('/api/store'))) {
    assert.deepEqual(route.has, [{ type: 'host', value: new URL(origin).hostname }])
  }
  assert.equal(rewrites.at(-1).destination, '/index.html')
  assert.equal((await GET(new Request('https://camarazareventa.com/api/store?section=productos'))).status, 404)
})
