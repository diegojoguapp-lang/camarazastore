import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { savedProductIds } from '../src/lib/useSavedProducts.js'

const compiled = await build({ entryPoints: ['src/lib/resellerCatalog.js'], bundle: true,
  write: false, format: 'esm', platform: 'node', define: { 'import.meta.env': '{}' } })
const { selectCatalogProducts, productFaqs, catalogAvailability, possibleProfit } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'))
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
test('profit uses the same sale basis in the list and the calculator, including zero and incomplete prices', () => {
  const product = { wholesale_price: '125000', suggested_price: '195000' }
  assert.equal(possibleProfit(product), 70000)
  assert.equal(possibleProfit(product, '200000'), 75000)
  assert.equal(possibleProfit(product, '125000'), 0)
  assert.equal(possibleProfit(product, '100000'), null)
  assert.equal(possibleProfit({ ...product, wholesale_price: null }), null)
  assert.equal(possibleProfit({ ...product, suggested_price: null }), null)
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
