import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { transport } from './operations-ui-fixtures.js'

const products = [
  { id: 'qa-camera', slug: 'camara-qa', name: 'Cámara QA', brand: 'Sate', category: 'Electrónica', main_image_url: '/demo-ecopower.png', available_stock_quantity: 4, suggested_price: 100000, wholesale_price: 70000, sort_priority: 1, long_description: 'Descripción de prueba', faqs: [{ question: '¿Trae cable?', answer: 'Sí.' }] },
  { id: 'qa-speaker', slug: 'parlante-qa', name: 'Parlante QA', category: 'Audio', available_stock_quantity: 0, suggested_price: 45000, wholesale_price: 10000 }
]
const fixture = 'const products = ' + JSON.stringify(products) + ';' +
  'export async function getProducts() { return products };' +
  'export async function getProductBySlug(slug) { const product = products.find(p => p.slug === slug); return product ? {product, images: [{ image_url: "/placeholder.svg" }]} : null }'
const registerFixture = `
if (name === 'cashier_register') {
  if (sessionStorage.getItem('qa-occupied')) return {data:{account:'Caja de prueba',state:'busy'}}
  if (p.p_action === 'open') sessionStorage.setItem('qa-turn', p.p_session)
  if (p.p_action === 'close') sessionStorage.removeItem('qa-turn')
  const id = sessionStorage.getItem('qa-turn')
  return {data:{id,account:'Caja de prueba',state:id?'open':'closed',opening:500,net:200,expected:700}}
}
if (name === 'pos_find') return {data:p.p_term === '001234' ? [{product_id:'p1',name:'Artículo de prueba',price:100}] : []}
if (name === 'pos_checkout') return {data:{number:11,at:new Date().toISOString(),register:'Caja de prueba',cashier:'Prueba',channel:p.p_body.channel,lines:[{name:'Artículo de prueba',qty:2,price:100,subtotal:200}],total:200,cash:200,bank:0,tender:p.p_body.tender,change:p.p_body.tender-200}}
if (name === 'trade_catalog') return {data:[{id:'m1',name:'Mayorista QA',price:45000,available:2}]}
`
const scratch = await mkdtemp(join(tmpdir(), 'camaraza-catalog-'))
const server = await createServer({ configFile: false, envDir: false, cacheDir: join(scratch, 'vite'), optimizeDeps: { entries: ['index.html'] },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '""', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '""' },
  plugins: [{ name: 'qa-catalog-data', enforce: 'pre',
    resolveId(id, importer) {
      if (id.endsWith('/supabase')) return '\0commercial-session'
      if (id === '../lib/api' && /\/(Catalogo|ProductDetail)\.jsx$/.test(importer || '')) return '\0catalog-fixture'
    },
    load(id) {
      if (id === '\0catalog-fixture') return fixture
      if (id === '\0commercial-session') return transport
        .replace("role:'reseller'", "role:sessionStorage.getItem('qa-profile') || 'reseller'")
        .replace("cash_sessions:[]", "cash_sessions:sessionStorage.getItem('qa-profile')==='admin'?[{id:'admin-shift',status:'open',financial_account_id:'a1',opened_by:'r1',account:{name:'Efectivo'}}]:[]")
        .replace("window.__calls.push({name,p});", "window.__calls.push({name,p});" + registerFixture)
    }
  }, react()], server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const profile = join(scratch, 'browser')
const browser = spawn(process.env.BROWSER_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
let ws
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('El navegador de prueba no inició.')), 20000)
    let output = ''
    browser.stderr.on('data', data => {
      output += data
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) { clearTimeout(timer); resolve(new URL(match[1])) }
    })
    browser.on('error', error => { clearTimeout(timer); reject(error) })
    browser.on('exit', code => { clearTimeout(timer); reject(new Error('Navegador cerrado: ' + code)) })
  })
  const pages = await (await fetch('http://' + endpoint.host + '/json/list')).json()
  ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let sequence = 0
  const pending = new Map()
  ws.onmessage = ({ data }) => {
    const reply = JSON.parse(data)
    const entry = pending.get(reply.id)
    if (!entry) return
    pending.delete(reply.id)
    if (reply.error) entry.reject(new Error(reply.error.message))
    else entry.resolve(reply.result)
  }
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  async function until(expression) {
    const end = Date.now() + 10000
    while (Date.now() < end) {
      if (await evaluate('Boolean(' + expression + ')')) return
      await new Promise(resolve => setTimeout(resolve, 90))
    }
    throw new Error('No se cumplió: ' + expression)
  }
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const open = path => send('Page.navigate', { url: origin + path })
  for (const width of [320, 390, 768, 1366]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 845, deviceScaleFactor: 1, mobile: width < 700 })
    await open('/catalogo')
    await until("document.querySelectorAll('.cz-card').length === 2")
    assert.equal(await evaluate("document.querySelector('.cz-card .cz-profit')?.innerText.includes('30.000 Gs.')"), true)
    assert.equal(await evaluate("/base de reventa|precio sugerido|comisión sugerida|70.000 Gs.|100.000 Gs./i.test(document.querySelector('.cz-resale').innerText)"), false)
    assert.ok(await evaluate('document.documentElement.scrollWidth') <= width + 1, 'overflow en catálogo, ' + width)
    if (width === 320) {
      await evaluate("document.documentElement.style.fontSize='200%'")
      assert.ok(await evaluate('document.documentElement.scrollWidth') <= width + 1, 'catálogo con texto al 200 %')
      await evaluate("document.documentElement.style.fontSize=''")
    }
    await click('.cz-card-link')
    await until("document.querySelector('.cz-item h1')?.textContent === 'Cámara QA'")
    assert.equal(await evaluate("document.querySelector('.cz-earnings .cz-profit')?.innerText.includes('30.000 Gs.')"), true)
    assert.equal(await evaluate("/base de reventa|precio sugerido|comisión sugerida|70.000 Gs.|100.000 Gs./i.test(document.querySelector('.cz-resale').innerText)"), false)
    assert.ok(await evaluate('document.documentElement.scrollWidth') <= width + 1, 'overflow en ficha, ' + width)
  }
  await click('.cz-calculator summary')
  await evaluate("document.querySelector('#cz-sale-price').focus()")
  await send('Input.insertText', { text: '120000' })
  await until("document.querySelector('#cz-sale-price').value === '120.000' && document.querySelector('.cz-earnings strong').innerText.includes('50.000 Gs.')")
  await click('.cz-calculator summary')
  await until("document.querySelector('.cz-earnings strong').innerText.includes('30.000 Gs.')")
  await click('.cz-thumbs button:nth-child(2)')
  await until("document.querySelector('.cz-main-photo img').src.endsWith('/placeholder.svg')")
  await click('.cz-item-save')
  await until("document.querySelector('.cz-item-save').getAttribute('aria-pressed') === 'true'")
  await open('/catalogo?guardados=1')
  await until("document.querySelectorAll('.cz-card').length === 1 && document.querySelector('.cz-card h2').textContent === 'Cámara QA'")
  await click('.cz-card-link')
  await until("document.querySelector('.cz-item h1')")
  await click('.cz-back')
  await until("location.search === '?guardados=1' && document.querySelector('.cz-save')")
  await click('.cz-save')
  await until("document.querySelector('.cz-empty h2')?.textContent.includes('Todavía no guardaste')")
  await open('/catalogo?q=camara&stock=available&categoria=Electr%C3%B3nica')
  await until("document.querySelectorAll('.cz-card').length === 1 && document.querySelector('.cz-card h2').textContent === 'Cámara QA'")
  await click('.cz-count button')
  await until("document.querySelectorAll('.cz-card').length === 2")
  if (await evaluate("document.querySelector('#cz-filters').hidden")) await click('.cz-filter-button')
  await evaluate("const select = document.querySelector('.cz-order select'); select.value = 'profit_desc'; select.dispatchEvent(new Event('change', { bubbles: true }))")
  await until("document.querySelector('.cz-card h2').textContent === 'Parlante QA'")
  if (await evaluate("document.querySelector('#cz-filters').hidden")) await click('.cz-filter-button')
  await until("!document.querySelector('#cz-filters').hidden")
  await evaluate("const stock = document.querySelectorAll('#cz-filters select')[1]; stock.value = 'sold_out'; stock.dispatchEvent(new Event('change', { bubbles: true }))")
  await until("document.querySelectorAll('.cz-card').length === 1 && document.querySelector('.cz-card h2').textContent === 'Parlante QA'")
  await evaluate("sessionStorage.setItem('qa-profile','wholesaler')")
  await open('/catalogo')
  await until("document.querySelector('h1')?.textContent==='Catálogo mayorista' && document.querySelector('.cz-card h2')?.textContent==='Mayorista QA'")
  assert.ok(!(await evaluate("document.body.innerText.includes('Base de reventa')")))
  console.log('Reventa: catálogo, ficha, ganancia por unidad, calculadora, filtros, fotos, guardados y acceso mayorista verificados.')
  if (!process.argv.includes('--catalog-only')) await verifyRegister()

  async function verifyRegister() {
    await evaluate("sessionStorage.setItem('qa-profile','cashier');sessionStorage.setItem('qa-occupied','yes')")
    await open('/admin/caja')
    await until("document.querySelector('.cashier-workspace h1')?.textContent==='Caja' && document.querySelector('.cashier-workspace header small')?.textContent==='Caja de prueba'")
    await open('/ayuda')
    await until("location.pathname==='/admin/caja' && document.querySelector('.cashier-workspace h1')")
    assert.equal(await evaluate("document.querySelector('.cz-admin-nav')===null"),true)
    assert.ok(await evaluate("document.body.innerText.includes('Pantalla completa')"))
    await until("document.querySelector('#occupied-register')?.textContent.includes('turno abierto')")
    assert.equal(await evaluate("document.querySelector('.pos-scan')"),null)
    await click('[aria-labelledby=occupied-register] button')
    await until("!document.querySelector('[aria-labelledby=occupied-register] button')?.disabled")
    assert.ok(await evaluate("!window.__calls.some(x => ['open','close'].includes(x.p?.p_action))"))
    await evaluate("sessionStorage.removeItem('qa-occupied');document.dispatchEvent(new Event('visibilitychange'))")
    await until("document.querySelector('.cashier-workspace h2')?.textContent==='Abrir turno'")
    await evaluate("document.querySelector('.cashier-workspace input[type=number]').focus()")
    await send('Input.insertText', { text: '500' })
    await click('.cashier-workspace form button.primary-button')
    await until("document.querySelector('.pos-scan input')")
    async function scanPayAndPrint() {
      for (let quantity = 1; quantity <= 2; quantity++) {
        await evaluate("document.querySelector('.pos-scan input').focus()")
        await send('Input.insertText', { text: '001234' })
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key:'Enter', code:'Enter', windowsVirtualKeyCode:13, text:'\r' })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key:'Enter', code:'Enter', windowsVirtualKeyCode:13 })
        await until("Number(document.querySelector('.pos-sale td input')?.value)===" + quantity)
      }
      await evaluate("document.querySelector('.pos-payment input[type=number]').focus()")
      await send('Input.insertText', { text: '250' })
      await click('.pos-payment button')
      await until("document.querySelector('.pos-ticket')?.innerText.includes('Vuelto')")
      assert.equal(await evaluate("window.__calls.filter(x=>x.name==='pos_checkout').length"), 1)
      assert.equal(await evaluate("window.__calls.find(x=>x.name==='pos_checkout').p.p_body.expected"), 200)
      await evaluate("window.print = () => { window.__printed = true }")
      await click('.pos-print button')
      await until("window.__printed")
      await send('Emulation.setEmulatedMedia', {media:'print'})
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.pos-print button')).display"), 'none')
      assert.equal(await evaluate("getComputedStyle(document.querySelector('#root')).display"), 'none')
      assert.equal(await evaluate("document.querySelector('body > .pos-paper .pos-ticket').innerText.includes('Vuelto')"), true)
      await send('Emulation.setEmulatedMedia', {media:'screen'})
    }
    await click('.pos-terminal header button:last-child')
    await until("document.querySelector('.pos-new-sale') && !document.querySelector('.pos-scan')")
    await click('.pos-new-sale')
    await until("document.querySelector('.pos-scan input') === document.activeElement")
    await scanPayAndPrint()
    await open('/admin/ventas')
    await until("location.pathname==='/login' && document.querySelector('input[type=password]')")
    await evaluate("sessionStorage.setItem('qa-profile','admin')")
    await send('Emulation.setDeviceMetricsOverride', {width:1060,height:900,deviceScaleFactor:1,mobile:false})
    await open('/admin/caja')
    await until("document.querySelector('.pos-new-sale') && !document.querySelector('.pos-new-sale').disabled")
    assert.ok(await evaluate("document.body.innerText.includes('Caja diaria')"))
    await click('.pos-new-sale')
    await until("location.search==='?venta=admin-shift' && document.querySelector('.pos-scan input')===document.activeElement")
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
    await scanPayAndPrint()
    assert.equal(await evaluate("window.__calls.find(x=>x.name==='pos_checkout').p.p_session"),'admin-shift')
    console.log('Catálogo y permisos verificados. Cajero y administrador: Nueva venta, dos escaneos, cobro, vuelto e impresión exclusiva del ticket.')
  }
} finally {
  ws?.close()
  browser.kill()
  await server.close()
}
