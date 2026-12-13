import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { savedProductIds } from '../src/lib/useSavedProducts.js'

const compiled = await build({ entryPoints: ['src/lib/resellerCatalog.js'], bundle: true,
  write: false, format: 'esm', platform: 'node', define: { 'import.meta.env': '{}' } })
const { selectCatalogProducts, productFaqs, catalogAvailability, resalePrices } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'))
const products = [
  { id: 'a', name: 'Máquina portátil', model: 'EP-2811', brand: 'Ecopower', category: 'Barbería', suggested_price: 90, wholesale_price: 55, sort_priority: 5, available_stock_quantity: 0, created_at: '2026-01-01' },
  { id: 'b', name: 'Parlante', category: 'Audio', suggested_price: 50, wholesale_price: 10, available_stock_quantity: 3, created_at: '2026-02-01' }
]
const select = patch => selectCatalogProducts(products, { search: '', category: '', stock: '', order: 'priority', savedOnly: false, saved: new Set(['a']), ...patch }).map(p => p.id)

test('reseller catalog finds accent-insensitive words across model, brand and name and combines availability and saved filters', () => {
  assert.deepEqual(select({ search: 'EP-2811  maquina' }), ['a'])
  assert.deepEqual(select({ category: 'Barbería', savedOnly: true, stock: 'sold_out' }), ['a'])
  assert.deepEqual(select({ savedOnly: true, stock: 'available' }), [])
  assert.deepEqual(select({ stock: 'available' }), ['b'])
})
test('reseller order uses profit, recency, name and priority without modifying the source', () => {
  for (const order of ['profit_desc', 'recent']) assert.deepEqual(select({ order }), ['b', 'a'])
  for (const order of ['name', 'priority']) assert.deepEqual(select({ order }), ['a', 'b'])
  assert.deepEqual(products.map(p => p.id), ['a', 'b'])
})
test('resale only uses the reseller base and suggested price, including zero margin', () => {
  const product = { wholesale_price: '125000', suggested_price: '195000', retail_price: 205000, trade_price: 100000 }
  assert.deepEqual(resalePrices(product), { base: 125000, suggested: 195000, profit: 70000 })
  assert.equal(resalePrices({ ...product, suggested_price: 125000 }).profit, 0)
  assert.deepEqual(resalePrices({ ...product, suggested_price: 110000 }), { base: 125000, suggested: null, profit: null })
})
test('unconfigured prices never turn into free products or inflated earnings', () => {
  for (const missing of [null, undefined, ' ', 'invalid', 0, -1, 0.5]) {
    assert.deepEqual(resalePrices({ wholesale_price: missing, suggested_price: 45000 }), { base: null, suggested: 45000, profit: null })
    assert.deepEqual(resalePrices({ wholesale_price: 125000, suggested_price: missing }), { base: 125000, suggested: null, profit: null })
  }
})
test('only configured FAQ answers appear, including legacy JSON and safely ignoring invalid data', () => {
  const real = { question: '¿Incluye cable?', answer: 'Sí' }
  assert.deepEqual(productFaqs({ reseller_group_text: 'Descripción anterior' }), [])
  assert.deepEqual(productFaqs({ faq_items: '[{}]', reseller_group_text: JSON.stringify([real]) }), [real])
  assert.deepEqual(productFaqs({ faqs: [null, { question: ' ', answer: 'x' }, real] }), [real])
})
test('saved product preferences accept only distinct string keys and recover from malformed local data', () => {
  for (const value of ['invalid', '{}', 'null']) assert.deepEqual([...savedProductIds(value)], [])
  assert.deepEqual([...savedProductIds('["sku-1",{},"sku-1",null,"sku-2"]')], ['sku-1', 'sku-2'])
})
test('stock takes tracked quantities first and preserves unknown or last-unit legacy states', () => {
  assert.deepEqual(catalogAvailability({ available_stock_quantity: 0, public_stock_status: 'disponible' }), { state: 'sold_out', label: 'Sin stock' })
  assert.equal(catalogAvailability({ available_stock_quantity: 1, public_stock_status: 'consultar_stock' }).label, '1 disponible')
  assert.equal(catalogAvailability({ public_stock_status: 'consultar_stock', stock_label: 'Disponible', track_inventory: false }).state, 'consult')
  assert.equal(catalogAvailability({ public_stock_status: 'ultimas_unidades' }).label, 'Últimas unidades')
})
