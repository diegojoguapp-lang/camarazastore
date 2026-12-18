import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { transport } from './operations-ui-fixtures.js'

const products = [
  { id: 'qa-camera', slug: 'camara-qa', name: 'Cámara QA', brand: 'Sate', category: 'Electrónica', main_image_url: '/demo-ecopower.png', available_stock_quantity: 4, suggested_price: 100000, wholesale_price: 70000, sort_priority: 1, long_description: 'Descripción de prueba', faqs: [{ question: '¿Trae cable?', answer: 'Sí.' }] },
  { id: 'qa-speaker', slug: 'parlante-qa', name: 'Parlante QA', category: 'Audio', available_stock_quantity: 0, suggested_price: 45000, wholesale_price: 10000 }
]
const fullShelf = products.concat([
  {...products[0], id:'extra-1', slug:'extra-1', name:'Bloques magnéticos con accesorios y piezas de construcción', wholesale_price:'125000', suggested_price:'195000', trade_price:100000},
  {...products[0], id:'extra-2', slug:'extra-2', name:'Producto sin precio sugerido', suggested_price:null}
])
const fixture = 'const products = ' + JSON.stringify(products) + ';' +
  'export async function getProducts() { return sessionStorage.getItem("qa-shelf") ? '+JSON.stringify(fullShelf)+' : products };' +
  'export async function getProductBySlug(slug) { const product = (await getProducts()).find(p => p.slug === slug); return product ? {product, images: slug==="extra-2"?[]:[{ image_url: "/demo-ecopower.png?gallery=2" }]} : null }'
const registerFixture = `
if(name==='seller_space'){
  const shop={name:'Tienda QA',slug:'tienda-qa',phone:'595981000001',live:true}
  const product={id:'qa-camera',name:'Cámara QA',slug:'camara-qa',photo:'/demo-ecopower.png',price:130000,base:70000,available:3}
  const week={start:'2026-12-07',end:'2026-12-13',due:'2026-12-14',balances:{available:80000,estimated:0,liquidating:0,pending_adjustments:0},lines:[],confirmed:80000}
  const profile={name:'María QA',store:shop.name,requests:1,lessons:[]}
  return { data:({week,summary:profile,item:{price:null},orders:[{ref:'T-100',customer:'Cliente QA',created:'2026-12-13T12:00:00Z',total:260000,contact:'595991000000',lines:[{...product,qty:2}]}],
    discover:${JSON.stringify(fullShelf)}.filter(p=>p.available_stock_quantity>0).map(p=>({...p,recent:5,gift:true})),read:{shop,products:[product]},price:{shop,products:[product]},
    lesson:{...profile,lessons:[{id:p.payload.lesson,done:p.payload.finished}]}})[p.action] }
}
if(name==='personal_store')return {data:{slug:p.k,name:'Tienda QA',phone:'595981000001',products:[{id:'qa-camera',name:'Cámara QA',price:130000,available:3,photo:'/demo-ecopower.png'}]}}
if(name==='personal_order')return {data:{ref:'T-100',total:260000}}
if (name === 'cashier_register') {
  if (sessionStorage.getItem('qa-occupied')) return {data:{account:'Caja de prueba',state:'busy'}}
  if (p.p_action === 'open') sessionStorage.setItem('qa-turn', p.p_session)
  if (p.p_action === 'close') sessionStorage.removeItem('qa-turn')
  const id = sessionStorage.getItem('qa-turn')
  return {data:{id,account:'Caja de prueba',state:id?'open':'closed',opening:500,net:200,expected:700}}
}
if (name === 'pos_find_with_photo') return {data:p.p_term === '001234' ? [{product_id:'p1',name:'Artículo de prueba',code:'001234',price:100}] : []}
const sampleLines = [
  {name:'Motocicleta Custom de bloques – 285 piezas',qty:1,price:95000,subtotal:95000,model:'MC-285',main_image_url:'/demo-ecopower.png'},
  {name:'Estadio Santiago Bernabéu – Puzzle 3D de 101 piezas',qty:2,price:60000,subtotal:120000,sku:'4112'}
]
if (name === 'pos_pickup_queue' || name === 'pos_find_pickups') return {data:[901,902].map(number=>({number,kind:'RE',action:'collect',amount:215000,customer:'Cliente de prueba',product:sampleLines[0].name,ordered:'2026-11-30T18:09:13Z'}))}
if (name === 'pos_lookup_order') {
  if (sessionStorage.getItem('qa-edit')) sampleLines[1].name='Producto reemplazado'
  return {data:{number:p.p_order,customer:'Cliente de prueba',ordered:'2026-11-30T18:09:13Z',amount:215000,delivery:0,lines:sampleLines}}
}
if (name === 'pos_receipts') {
  if (p.p_number===900187) return {data:[{number:900187,at:'2026-11-30T18:09:13Z',register:'Efectivo',client_code:'MI',channel:'counter',lines:sampleLines,total:215000,cash:215000,bank:0,tender:250000,change:35000}]}
  return {data:JSON.parse(sessionStorage.getItem('qa-tickets')||'[]').filter(t=>!p.p_number || p.p_number===t.number)}
}
if (name === 'pos_checkout') {
  const ticket={number:11,at:new Date().toISOString(),register:'Caja de prueba',cashier:'Prueba',channel:p.p_body.channel,lines:[{name:'Artículo de prueba',qty:2,price:100,subtotal:200}],total:200,cash:200,bank:0,tender:p.p_body.tender,change:p.p_body.tender-200}
  sessionStorage.setItem('qa-tickets',JSON.stringify([ticket]))
  return {data:ticket}
}
if (name === 'trade_catalog') return {data:[
  {id:'m1',name:'Mayorista QA',price:400000,available:2,main_image_url:product.main_image_url},
  {id:'m2',name:'Parlante portátil con conexión Bluetooth y luz de colores',price:200000,available:4,main_image_url:product.main_image_url},
  {id:'m3',name:'Cámara de prueba',price:200000,available:0,main_image_url:product.main_image_url}
]}
if (name === 'trade_product_description') {
  if (p.p_product_id === 'm1') return {data:'Cámara portátil con batería recargable.\\nIncluye cable y estuche.\\n' + 'Características del producto. '.repeat(35)}
  if (p.p_product_id === 'm2' && window.descriptionOffline) return {error:{message:'offline'}}
  return {data:p.p_product_id === 'm2' ? 'Parlante portátil.' : null}
}
if (name === 'trade_create_pickup') {
  const key = sessionStorage.getItem('qa-request')
  if (!key) {sessionStorage.setItem('qa-request',p.p_request);return {error:{message:'Failed to fetch'}}}
  return key===p.p_request ? {data:245} : {error:{message:'duplicado'}}
}
if (name==='get_my_payment_receipts_v2') return {data:[{id:'pay1',status:'paid',net_paid:50000,gross_commission:50000,payment_date:day,bank_name_snapshot:'Banco de prueba',batch:{period_start:day,period_end:day},items:[{id:'item1',sale:rows[2],commission_amount_snapshot:50000}]}]}
if (name==='get_my_operation_sales_v2' && p.p_id) return {data:{rows:rows.filter(r=>r.id===p.p_id).map(r=>({...r,items:[{quantity:1,product_name:product.name,line_commission_total:50000,line_subtotal:150000}]}))}}
if (name==='get_my_reseller_dashboard') return {data:[{current_period_delivered_sales:1,current_period_commission:50000,next_payment_date:day}]}
if (name==='get_my_performance') return {data:{weeks:[{week_start:day,sales:1,commission:50000}],total_sales:3,generated_commission:50000}}
if (name==='get_my_achievements') return {data:[{achievement_key:'first_sale',unlocked_at:day,target_value:1,current_value:1}]}
if (name==='get_my_goals' || name==='update_my_goals') return {data:[{weekly_sales_goal:10,weekly_commission_goal:500000}]}
if (name==='get_my_activity') return {data:[{id:1,activity_type:'payment',amount:50000,created_at:day}]}
`
const scratch = await mkdtemp(join(tmpdir(), 'camaraza-catalog-'))
const server = await createServer({ configFile: false, envDir: false, cacheDir: join(scratch, 'vite'), optimizeDeps: { entries: ['index.html'] },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '""', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '""' },
  plugins: [{ name: 'qa-catalog-data', enforce: 'pre',
    resolveId(id, importer) {
      if (id.endsWith('/supabase')) return '\0commercial-session'
      if (id === '../lib/api' && /\/(Catalogo|ProductDetail|ResellerOrder)\.jsx$/.test(importer || '')) return '\0catalog-fixture'
    },
    load(id) {
      if (id === '\0catalog-fixture') return fixture
      if (id === '\0commercial-session') return transport
        .replace("role:'reseller'", "role:sessionStorage.getItem('qa-profile') || 'reseller'")
        .replace("session:{user:{id:'r1'}}", "session:sessionStorage.getItem('qa-profile')==='guest'?null:{user:{id:'r1'}}")
        .replace("const tables={", "const tables={help_videos:[{id:'video1',title:'Cómo empezar',video_url:'https://example.org/video'}],social_links:[{network:'whatsapp',url:'https://wa.me/595981000001'}],reseller_applications:JSON.parse(sessionStorage.getItem('qa-apps')||'[]'),")
        .replace("export const supabase={", `export const supabase={functions:{async invoke(name,{body}) {
          if(name!=='reseller-applications') throw Error('Función inesperada')
          if(body.action==='submit') {
            const row={id:'app1',full_name:body.name,city:body.city,email:body.email,age:body.age,whatsapp:body.whatsapp,source:body.source,experienced:body.experienced,motivation:body.motivation,submitted_at:new Date().toISOString(),approved_at:null}
            sessionStorage.setItem('qa-apps',JSON.stringify([row]))
            return {data:{received:true}}
          }
          window.__qaApprovals=(window.__qaApprovals||0)+1
          const row=tables.reseller_applications.find(row=>row.id===body.id)
          row.approved_at=new Date().toISOString()
          sessionStorage.setItem('qa-apps',JSON.stringify(tables.reseller_applications))
          return {data:{approved:true}}
        }},`)
        .replace("resolve({data:single?", "resolve({count:data.length,data:single?")
        .replace("if(method==='range')", "if(method==='is')data=data.filter(r=>r[args[0]]===null);if(method==='not')data=data.filter(r=>r[args[0]]!==null);if(method==='range')")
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
    throw new Error('No se cumplió: ' + expression + ' · '+await evaluate("document.body.innerText.slice(0,700)"))
  }
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const open = path => send('Page.navigate', { url: origin + path })
  async function checkPrices(selector) {
    const prices = await evaluate(`[...document.querySelectorAll('${selector} > div')].map(row=>[row.querySelector('dt').innerText, row.querySelector('dd').innerText])`)
    assert.deepEqual(prices.slice(0,2), [['Precio base','70.000 Gs.'],['Precio sugerido','100.000 Gs.']])
    assert.equal(await evaluate("document.querySelectorAll('.cz-calculator, #cz-sale-price, .cz-earnings input').length"),0)
  }
  async function captureResale(name, width) {
    if (!process.argv.includes('--capturas')) return
    await until('document.fonts.status==="loaded" && [...document.images].every(img=>img.complete || img.loading==="lazy")')
    const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
    await writeFile(join(scratch,'reventa-'+name+'-'+width+'.png'),Buffer.from(shot.data,'base64'))
  }
  await send('Page.addScriptToEvaluateOnNewDocument',{source:"Object.defineProperty(navigator,'share',{value:async()=>{},configurable:true})"})
  await open('/catalogo')
  await until("document.querySelector('.cz-load-order')")
  await click('.cz-load-order')
  await until("document.querySelector('.wo-gain output')?.textContent === '30.000 Gs.'")
  await evaluate("window.open = url => {window.orderUrl = url}")
  for (const [field, value] of [['client', 'Cliente de prueba'], ['phone', '0981 000 000'], ['price', '125000']]) {
    await evaluate("(() => {const node=document.querySelector('#wo-"+field+"');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,'"+value+"');node.dispatchEvent(new Event('input',{bubbles:true}))})()")
  }
  await until("document.querySelector('.wo-gain output')?.textContent === '55.000 Gs.'")
  await click('.wo-actions .wo-primary')
  await until("document.querySelector('.wo-route')")
  await click('.wo-route input[value="pickup"]')
  await click('.wo-actions .wo-primary')
  await until("document.querySelector('.wo-payment')")
  await click('.wo-payment input[value="bank"]')
  await click('.wo-actions .wo-primary')
  await until("document.querySelector('.wo-review')")
  assert.equal(await evaluate('Boolean(window.orderUrl)'), false)
  await click('.wo-actions .wo-primary')
  await until('window.orderUrl')
  const orderUrl = new URL(await evaluate('window.orderUrl'))
  assert.equal(orderUrl.origin + orderUrl.pathname, 'https://wa.me/595986771522')
  assert.match(orderUrl.searchParams.get('text'), /Transferencia/)
  assert.match(orderUrl.searchParams.get('text'), /125\.000/)
  assert.doesNotMatch(orderUrl.searchParams.get('text'), /70\.000|55\.000|ganancia|base|vuelto/i)
  await click('.wo-title button')
  await click('.wo-notice .wo-secondary')
  for (const width of [320, 390, 768, 1366]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 845, deviceScaleFactor: 1, mobile: width < 700 })
    await open('/catalogo')
    await until("document.querySelectorAll('.cz-card').length === 2")
    assert.equal(await evaluate("document.querySelector('.cz-card .cz-profit')?.innerText.includes('30.000 Gs.')"), true)
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.cz-card:first-child .cz-card-prices dd')].map(x=>x.innerText)"),['70.000 Gs.'])
    assert.equal(await evaluate("document.querySelector('.cz-profit-link').nextElementSibling.className"),'cz-card-prices')
    assert.equal(await evaluate("document.querySelectorAll('.cz-card .cz-load-order').length"), 2)
    assert.equal(await evaluate("document.querySelector('.cz-load-order').getAttribute('href')"), '/producto/camara-qa/cargar-venta')
    await captureResale('catalogo',width)
    assert.ok(await evaluate('document.documentElement.scrollWidth') <= width + 1, 'overflow en catálogo, ' + width)
    if (width === 320) {
      await evaluate("document.documentElement.style.fontSize='200%'")
      assert.ok(await evaluate('document.documentElement.scrollWidth') <= width + 1, 'catálogo con texto al 200 %')
      await evaluate("document.documentElement.style.fontSize=''")
    }
    await click('.cz-card-link')
    await until("document.querySelector('.cz-item h1')?.textContent === 'Cámara QA'")
    assert.equal(await evaluate("document.querySelector('.cz-earnings .cz-profit')?.innerText.includes('30.000 Gs.')"), true)
    await checkPrices('.cz-earnings')
    assert.equal(await evaluate("document.querySelector('.cz-item-info .cz-load-order').getAttribute('href')"), '/producto/camara-qa/cargar-venta')
    assert.equal(await evaluate("document.querySelector('.rs-download').textContent.includes('Compartir foto')"), false)
    await captureResale('ficha',width)
    assert.ok(await evaluate('document.documentElement.scrollWidth') <= width + 1, 'overflow en ficha, ' + width)
  }
  await evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})")
  await click('.cz-copy-price')
  await until("window.copied")
  assert.equal(await evaluate("window.copied"),'Cámara QA · 100.000 Gs.')
  await click('.rs-arrow.next')
  await until("document.querySelector('.cz-main-photo img').src.endsWith('/demo-ecopower.png?gallery=2')")
  await click('.cz-thumbs button:first-child')
  await until("document.querySelector('.cz-main-photo img').src.endsWith('/demo-ecopower.png')")
  await evaluate("window.downloads=[]; window.anchorClick=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){if(this.download)window.downloads.push(this.download);else window.anchorClick.call(this)}")
  await click('.rs-download .cz-download')
  await until("window.downloads[0]?.endsWith('-1.png')")
  await click('.rs-arrow.next')
  await click('.rs-download .cz-download')
  await until("window.downloads[1]?.endsWith('-2.png')")
  await click('.rs-download > div button:first-child')
  await until("window.downloads[2]?.endsWith('.zip')")
  await evaluate("HTMLAnchorElement.prototype.click=window.anchorClick")
  await click('.rs-add summary')
  await click('.rs-add form button')
  await until("document.querySelector('.rs-add').textContent.includes('Guardado en tu tienda')")
  assert.equal(await evaluate("window.__calls.find(x=>x.name==='seller_space' && x.p.action==='price')?.p.payload.price"),100000)
  await click('.cz-item-save')
  await until("document.querySelector('.cz-item-save').getAttribute('aria-pressed') === 'true'")
  await click('.cz-back')
  await until("document.querySelector('.cz-saved-view')?.textContent.includes('(1)')")
  await click('.cz-saved-view')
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
  await until("document.querySelector('h1')?.textContent==='Catálogo mayorista' && document.querySelector('.tr-product h2')?.textContent==='Mayorista QA'")
  assert.ok(!(await evaluate("document.body.innerText.includes('Base de reventa')")))
  await verifyTradeAndAccount()
  console.log('Reventa: precios visibles, copia para cliente, ganancia por unidad, filtros, fotos, guardados y acceso mayorista verificados.')
  await verifyMobileShelf()
  await open('/panel/asistente')
  await until("document.querySelector('.rs-list .rs-row')")
  await click('.rs-list .rs-row')
  await until("document.querySelector('.rs-answer')?.textContent.includes('Cámara QA')")
  await open('/panel/academia')
  await until("document.querySelector('.rs-list .rs-row')")
  await click('.rs-list .rs-row')
  await until("document.querySelector('.rs-box .rs-btn')")
  await click('.rs-box .rs-btn')
  await until("document.querySelector('progress')?.value===1")
  await open('/panel/tienda')
  await until("document.querySelector('.rs-identity')")
  await click('.rs-page > .rs-btn')
  await until("document.querySelector('.rs-cart.preview')")
  await evaluate("sessionStorage.setItem('qa-profile','guest')")
  await open('/tienda/tienda-qa')
  await until("document.querySelector('.rs-grid .rs-btn')")
  assert.equal(await evaluate("/base|comisión|ganancia|70[.]000/i.test(document.body.innerText)"),false)
  await click('.rs-grid .rs-btn')
  await click('.rs-step button:last-child')
  await until("document.querySelector('.rs-cart').textContent.includes('260.000')")
  await open('/tienda/otra')
  await until("document.querySelector('.rs-cart')?.textContent.includes('(0)')")
  await open('/tienda/tienda-qa')
  await until("document.querySelector('.rs-cart')?.textContent.includes('(2)')")
  await click('.rs-cart button')
  for(const [name,text] of [['name','Prueba'],['tel','0981000001']]) {
    await evaluate("document.querySelector('[autocomplete="+name+"]').focus()")
    await send('Input.insertText',{text})
  }
  await click('.rs-form .rs-btn')
  await until("document.querySelector('.rs-form a.rs-btn')?.href.includes('T-100')")
  assert.equal(await evaluate("window.__calls.filter(c=>c.name==='personal_order').length"),1)
  await verifySignup()
  if (!process.argv.includes('--catalog-only')) await verifyRegister()

  async function verifyTradeAndAccount() {
    const resize = width=>send('Emulation.setDeviceMetricsOverride',{width,height:845,deviceScaleFactor:1,mobile:width<700})
    async function check(name,width) {
      assert.ok(await evaluate('document.documentElement.scrollWidth')<=width+1,'Desborde en '+name+' a '+width)
      if (!process.argv.includes('--capturas') || width===320) return
      const shot=await send('Page.captureScreenshot',{format:'png'})
      await writeFile(join(scratch,name+'-'+width+'.png'),Buffer.from(shot.data,'base64'))
    }
    if (process.argv.includes('--capturas')) console.log(scratch)
    for(const width of [1366,390,320]) {
      await resize(width)
      await check('catalogo',width)
      await click('.tr-details')
      await until("document.querySelector('.tr-description p')?.textContent.includes('Incluye cable y estuche.')")
      assert.ok(await evaluate("document.querySelector('.tr-description strong').textContent.includes('400.000')"))
      assert.ok(await evaluate("document.querySelector('.tr-zoom').scrollWidth<=document.querySelector('.tr-zoom').clientWidth"))
      await check('detalle-mayorista',width)
      await click('.tr-zoom header button')
    }
    await resize(390)
    assert.equal(await evaluate("document.querySelector('.tr-product:last-child .tr-add').disabled && !document.querySelector('input[type=number]')"),true)
    await click('.tr-photo')
    await until("document.querySelector('.tr-zoom[open] .tr-description p')?.textContent.includes('Cámara portátil')")
    await click('.tr-zoom header button')
    await evaluate('window.descriptionOffline=true')
    await click('.tr-product:nth-child(2) .tr-details')
    await until("document.querySelector('.tr-description [role=alert] button')")
    await evaluate('window.descriptionOffline=false')
    await click('.tr-description button')
    await until("document.querySelector('.tr-description p')?.textContent==='Parlante portátil.'")
    await click('.tr-zoom header button')
    await click('.tr-product:last-child .tr-details')
    await until("document.querySelector('.tr-description p')?.textContent.includes('todavía no tiene descripción')")
    await click('.tr-zoom header button')
    await click('.tr-add')
    await click('.tr-step button:last-child')
    assert.equal(await evaluate("document.querySelector('.tr-step button:last-child').disabled"),true)
    await click('.tr-cart')
    assert.equal(await evaluate("document.querySelector('dialog footer .tr-primary').disabled && document.querySelector('dialog').innerText.includes('Faltan 200.000')"),true)
    await click('.tr-remove')
    await until("document.querySelector('dialog .tr-empty')")
    await click('dialog header button')
    await click('.tr-add')
    await click('.tr-step button:last-child')
    await click('.tr-product:nth-child(2) .tr-add')
    await open('/precio-mayorista')
    await until("location.pathname==='/precio-mayorista' && document.querySelector('.tr-dock b')?.innerText.includes('1.000.000')")
    await click('.tr-dock button')
    await until("document.querySelector('dialog[open] footer .tr-primary:enabled')")
    await check('carrito',390)
    await click('dialog footer .tr-primary')
    await until("document.querySelector('dialog input[type=tel]')")
    await evaluate("document.querySelector('dialog input[type=tel]').focus()")
    await send('Input.insertText',{text:'abc'})
    await click('dialog button[type=submit]')
    await until("document.querySelector('dialog [role=alert]')?.innerText.includes('celular válido')")
    assert.equal(await evaluate("window.__calls.some(c=>c.name==='trade_create_pickup')"),false)
    await evaluate("document.querySelector('dialog input[type=tel]').select()")
    await evaluate("document.querySelector('dialog input[type=tel]').focus()")
    await send('Input.insertText',{text:'0981123456'})
    await click('dialog button[type=submit]')
    await until("document.querySelector('dialog [role=alert]')")
    await open('/precio-mayorista')
    await until("document.querySelector('dialog button[type=submit]')?.innerText==='Verificar pedido' && !document.querySelector('[role=alert]')")
    await click('dialog button[type=submit]')
    await until("document.querySelector('.tr-done strong')?.textContent.includes('245')")
    assert.deepEqual(await evaluate("window.__calls.find(c=>c.name==='trade_create_pickup').p.p_items"),[{id:'m1',qty:2,price:400000},{id:'m2',qty:1,price:200000}])
    await open('/catalogo')
    await until("location.pathname==='/catalogo' && document.querySelector('.tr-last')?.innerText.includes('245')")
    await click('.tr-last')
    await until("document.querySelector('.tr-done strong')?.textContent.includes('245')")
    assert.equal(await evaluate("window.__calls.some(c=>c.name==='trade_create_pickup')"),false)
    await evaluate("sessionStorage.setItem('qa-profile','admin')")
    await open('/admin/catalogo-mayorista')
    await until("document.querySelector('.tr-note')?.innerText.includes('Vista previa')")
    await click('.tr-add')
    await click('.tr-cart')
    assert.equal(await evaluate("!!document.querySelector('dialog footer') && !document.querySelector('dialog footer .tr-primary')"),true)
    await evaluate("sessionStorage.setItem('qa-profile','reseller')")
    await open('/')
    await until("document.querySelector('.rs-nav a:nth-child(4)')?.pathname==='/panel/ventas'")
    await click('.rs-nav a:nth-child(4)')
    await until("document.querySelector('.rx-order-row')")
    await evaluate("document.querySelector('.ov-sale-filters input').focus()")
    await send('Input.insertText',{text:'PED-000001'})
    await until("window.__calls.some(c=>c.name==='get_my_operation_sales_v2' && c.p.p_search==='1') && document.querySelector('.rx-order-row')")
    await click('.rx-order-row')
    await until("document.querySelector('.rx-timeline')")
    await click('.back-link')
    await until("document.querySelector('.ov-sale-filters input')?.value==='PED-000001'")
    for(const [url,selector] of [['/panel','.rs-hero'],['/panel/hoy','.rx-week'],['/panel/cuenta','.rs-identity'],['/panel/tienda','.rs-identity'],['/panel/asistente','.rs-query'],['/panel/academia','.rs-list'],['/panel/ideas','.rs-options'],['/panel/ganancias','.rs-totals'],['/panel/ventas','.rx-order-row'],['/panel/ventas/s1','.rx-timeline'],['/panel/pagos','.rx-payment'],['/panel/pagos/pay1','.rx-info-list'],['/panel/progreso','.rx-week-line'],['/panel/progreso?seccion=objetivos','.rx-goal-line'],['/panel/logros','.rx-achievement'],['/panel/perfil','.rx-activity-row'],['/panel/cuenta-bancaria','.rx-form']]) {
      await open(url)
      await until('document.querySelector('+JSON.stringify(selector)+')')
      for(const width of [1366,390,320]) {
        await resize(width)
        await check(url.replace(/[^a-z0-9]/gi,'-'),width)
      }
      if(selector==='.rx-goal-line') {
        await click('.rx-form button')
        await until("document.body.innerText.includes('Objetivos guardados')")
      }
    }
    console.log('Carrito mayorista, retiro, recuperación del pedido y secciones de Mi cuenta verificadas.')
  }

  async function verifyMobileShelf() {
    await evaluate("sessionStorage.setItem('qa-profile','reseller');sessionStorage.setItem('qa-shelf','1')")
    for (const width of [320, 390, 430]) {
      await send('Emulation.setDeviceMetricsOverride', {width,height:844,deviceScaleFactor:1,mobile:true})
      await open('/catalogo')
      await until("document.querySelectorAll('.cz-card').length===4")
      await captureResale('grilla',width)
      assert.deepEqual(await evaluate("[...document.querySelectorAll('.cz-card:has([href=\"/producto/extra-1\"]) dd, .cz-card:has([href=\"/producto/extra-1\"]) .cz-profit strong')].map(el=>el.textContent)"),['70.000 Gs.','125.000 Gs.'])
      const grid = await evaluate(`(() => {
        document.querySelector('.cz-products').scrollIntoView()
        const rects=[...document.querySelectorAll('.cz-card')].map(x=>x.getBoundingClientRect())
        const photo=document.querySelector('.cz-card-photo').getBoundingClientRect()
        const target=document.elementFromPoint(photo.x+photo.width/2,photo.y+photo.height/2)
        return {two:rects[0].top===rects[1].top && rects[2].top===rects[3].top && rects[2].top>rects[0].top,
          fit:rects[3].bottom-rects[0].top<innerHeight, fills:photo.width>rects[0].width*.85,
          clickable:!!target?.closest('.cz-card-link'), color:getComputedStyle(document.querySelector('.cz-profit-link')).color}
      })()`)
      assert.deepEqual(grid,{two:true,fit:true,fills:true,clickable:true,color:'rgb(255, 255, 255)'},'Tarjetas a '+width+' px')
      await click('.cz-profit-link')
      await until("location.hash==='#ganancia' && document.activeElement.id==='ganancia'")
      await checkPrices('.cz-earnings')
    }
    await open('/producto/extra-2')
    await until("document.querySelector('.cz-earnings .cz-profit')?.innerText.includes('A consultar')")
    assert.equal(await evaluate("!!document.querySelector('.cz-copy-price,.rs-arrow,.cz-thumbs')"), false)
    await evaluate("sessionStorage.removeItem('qa-shelf')")
  }

  async function verifySignup() {
    await evaluate("sessionStorage.setItem('qa-profile','guest')")
    await open('/')
    await until("location.pathname==='/login' && document.querySelector('.reseller-entry-links')")
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.reseller-entry-links a')].map(a=>a.textContent)"),['Videos de ayuda','Registrarse'])
    await click('a[href="/ayuda"].secondary-button')
    await until("document.querySelector('.course-video-card h3')?.textContent==='Cómo empezar'")
    await open('/registro')
    await until("document.querySelector('.reseller-signup form, form.reseller-signup')")
    async function type(selector, value) {
      await evaluate('document.querySelector('+JSON.stringify(selector)+').focus()')
      await send('Input.insertText', {text:value})
    }
    await type('[autocomplete=name]','Persona de prueba')
    await type('[autocomplete=address-level2]','Luque')
    await type('input[type=number]','40')
    await type('input[type=tel]','0981123456')
    for (const width of [320, 390, 1366]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<700})
      assert.ok(await evaluate(`(() => {
        const input = document.querySelector('.reseller-signup input[type=tel]')
        const hint = document.getElementById(input.getAttribute('aria-describedby'))
        return hint?.innerText.includes('Te avisaremos por WhatsApp') && hint.offsetHeight > 0
          && hint.getBoundingClientRect().top >= input.getBoundingClientRect().bottom
          && document.documentElement.scrollWidth <= innerWidth + 1
      })()`),'Aviso de WhatsApp debajo del número a '+width+' px')
      if(process.argv.includes('--capturas')) await writeFile(join(scratch,'registro-'+width+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
    }
    await click('.reseller-signup button[type=submit]')
    await until("document.querySelector('input[type=radio]')")
    await click('input[type=radio][value=no]')
    await evaluate("const source=document.querySelector('.reseller-signup select');source.value='TikTok';source.dispatchEvent(new Event('change',{bubbles:true}))")
    await type('textarea','Para vender desde casa')
    await click('.reseller-signup button[type=submit]')
    await until("document.querySelector('[autocomplete=new-password]')")
    await type('input[type=email]','solicitante@example.test')
    await type('input[type=password]','Clave-solo-prueba-123')
    await click('.reseller-signup button[type=submit]')
    await until("document.querySelector('.reseller-signup h1')?.textContent==='Solicitud enviada'")
    assert.ok(await evaluate("document.querySelector('.reseller-signup a[href*=\u0022wa.me\u0022]')?.href.includes('text=')"))
    await evaluate("sessionStorage.setItem('qa-profile','admin')")
    const notice = '.cz-admin-nav a[href="/admin/revendedores"] .cz-application-dot'
    await open('/admin/revendedores')
    await until("document.querySelector('.rv-heading a[href*=solicitudes] .cz-application-dot')")
    assert.equal(await evaluate(`document.querySelector('${notice}')?.getAttribute('aria-label')`),'Solicitudes pendientes')
    await click('.rv-heading a[href*=solicitudes]')
    await until("document.querySelector('.ra-candidate')")
    await click('.ra-candidate')
    await until("document.querySelector('.ra-answers')?.innerText.includes('Para vender desde casa')")
    assert.ok(await evaluate("document.querySelector('.ra-panel footer a').href.startsWith('https://wa.me/595981123456?')"))
    await click('.ra-panel footer button')
    await until("document.querySelector('.ra-confirm[open]')?.innerText.includes('solicitante@example.test')")
    await click('.ra-confirm button:first-child')
    assert.equal(await evaluate("document.querySelectorAll('.ra-confirm').length"),0)
    assert.equal(await evaluate("window.__qaApprovals||0"),0)
    assert.ok(await evaluate(`!!document.querySelector('${notice}')`))
    await click('.ra-panel footer button')
    await click('.ra-confirm button.ra-primary')
    await until("document.querySelector('.ra-success a')?.href.startsWith('https://wa.me/595981123456?')")
    assert.equal(await evaluate("window.__qaApprovals"),1)
    await until(`!document.querySelector('${notice}')`)
    await click('.ra-next')
    await until("document.querySelector('.reseller-applications').innerText.includes('No hay solicitudes pendientes')")
    await click('.ra-tabs button:nth-child(2)')
    await until("document.querySelector('.ra-candidate')")
    await click('.ra-candidate')
    await until("document.querySelector('.ra-panel footer a.ra-primary')")
    assert.equal(await evaluate("document.querySelectorAll('.ra-panel footer button').length"),0)
    const applicant=await evaluate("JSON.parse(sessionStorage.getItem('qa-apps'))[0]")
    const names=['Andrea Benítez','Marcos Ferreira','Laura Riveros','Javier Rojas','Susana Rodríguez','Lucas Sosa','Carmen Vera','Sofía Gómez']
    const fixtures=names.map((full_name,i)=>({...applicant,id:'app-'+i,full_name,approved_at:null,
      email:i===7?'cuentaconcorreomuylargoparacomprobarquelosdatosnoserecorten@example.test':'persona'+i+'@example.test',
      city:['Luque','San Lorenzo','Lambaré','Asunción'][i%4],sales_channel:'Redes sociales',
      motivation:'Quiero generar ingresos extra desde casa y vender a mis contactos por redes sociales.',
      whatsapp:String(595981000010+i),submitted_at:'2026-12-15T1'+i+':30:00Z'}))
    await evaluate("sessionStorage.setItem('qa-apps',"+JSON.stringify(JSON.stringify([...fixtures,applicant]))+")")
    for(const width of [320,390,768,1366]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:940,deviceScaleFactor:1,mobile:width<700})
      await open('/admin/revendedores?solicitudes=1')
      await until("document.querySelector('.ra-candidate strong')?.textContent==='Andrea Benítez'")
      if (width <= 960) {
        await click('.cz-menu-button')
        await until(`document.querySelector('.cz-admin-mobile-nav[open] ${notice}')?.getBoundingClientRect().width>0`)
        await click('.cz-mobile-nav-heading button')
      } else {
        assert.ok(await evaluate(`document.querySelector('.cz-admin-rail ${notice}')?.getBoundingClientRect().width>0`))
      }
      assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.ra-tabs span'),el=>el.innerText)"),['8','1'])
      await click('.ra-candidate')
      await until("document.querySelector('.ra-identity h2')?.innerText==='Andrea Benítez'")
      const fits="document.documentElement.scrollWidth<=innerWidth+1 && ![...document.querySelectorAll('.reseller-applications *')].some(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth+2 && el.tagName!=='INPUT')"
      assert.ok(await evaluate(fits),'Ancho de la solicitud '+width)
      assert.ok(await evaluate("document.querySelector('.ra-status').getBoundingClientRect().height<35"),'Estado legible '+width)
      if(process.argv.includes('--capturas')) await writeFile(join(scratch,'solicitudes-'+width+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
      await click('.ra-back')
      for(const phone of ['0981 000 017','+595 981 000 017']) {
        await type('.ra-search input',phone)
        await until("document.querySelector('.ra-candidate strong')?.textContent==='Sofía Gómez'")
        await click('.ra-search button')
        await until("document.querySelectorAll('.ra-candidate').length===7")
      }
      await type('.ra-search input','sofia')
      await until("document.querySelectorAll('.ra-candidate').length===1")
      await click('.ra-candidate')
      await until("document.querySelector('.ra-identity h2')?.innerText==='Sofía Gómez'")
      assert.ok(await evaluate(fits),'Ancho con correo largo '+width)
      await click('.ra-panel footer button')
      await until("document.querySelector('.ra-confirm[open]')?.innerText.includes('Sofía Gómez')")
      assert.ok(await evaluate(fits),'Ancho de confirmación '+width)
      await click('.ra-confirm button:first-child')
      await click('.ra-back')
      await click('.ra-search button')
      await until("document.querySelectorAll('.ra-candidate').length===7")
      await click('.ra-pages button:last-child')
      await until("document.querySelector('.ra-candidate strong')?.textContent==='Sofía Gómez'")
    }
    await click('.ra-candidate')
    await until("document.querySelector('.ra-identity h2')?.innerText==='Sofía Gómez'")
    await click('.ra-panel footer button')
    await click('.ra-confirm button.ra-primary')
    await until("document.querySelector('.ra-success a')?.href.startsWith('https://wa.me/595981000017?')")
    assert.ok(await evaluate(`!!document.querySelector('${notice}')`),'Quedan solicitudes pendientes')
    await click('.ra-next')
    await until("document.querySelector('.ra-identity h2')?.innerText==='Andrea Benítez'")
    console.log('Móvil 2×2, ingreso, videos, registro, aviso de pendientes, aprobación y aviso de WhatsApp verificados con datos de prueba.')
  }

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
    await evaluate("document.querySelector('.cashier-workspace form input[inputmode=numeric]').focus()")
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
      await evaluate("document.querySelector('.pos-payment input[inputmode=numeric]').focus()")
      await send('Input.insertText', { text: '250' })
      await click('.pos-payment button.primary-button')
      await until("document.querySelector('.register-paid')?.innerText.includes('Vuelto') && !document.querySelector('.ticket-latest').disabled")
      assert.equal(await evaluate("document.querySelector('.ticket-preview')"),null)
      assert.equal(await evaluate("window.__calls.filter(x=>x.name==='pos_checkout').length"), 1)
      assert.equal(await evaluate("window.__calls.find(x=>x.name==='pos_checkout').p.p_body.expected"), 200)
      await evaluate("window.print = () => { window.__printed = true }")
      await click('.ticket-latest')
      await until("document.querySelector('.register-tickets[open] .pos-ticket')?.innerText.includes('Vuelto')")
      await click('.pos-ticket-actions button.primary-button')
      await until("window.__printed")
      await send('Emulation.setEmulatedMedia', {media:'print'})
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.register-tickets')).display"), 'none')
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.pos-paper .ticket-name')).fontWeight"),'400')
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.pos-paper .ticket-name')).color"),'rgb(0, 0, 0)')
      assert.equal(await evaluate("getComputedStyle(document.querySelector('#root')).display"), 'none')
      assert.equal(await evaluate("document.querySelector('body > .pos-paper .pos-ticket').innerText.includes('Vuelto')"), true)
      await send('Emulation.setEmulatedMedia', {media:'screen'})
      await click('.ticket-toolbar button')
      assert.equal(await evaluate("window.__calls.filter(x=>x.name==='pos_checkout').length"),1)
    }
    await click('.pos-terminal header button:last-child')
    await until("document.querySelector('.pos-new-sale') && !document.querySelector('.pos-scan')")
    await click('.pos-new-sale')
    await until("document.querySelector('.pos-scan input') === document.activeElement")
    await evaluate("[...document.querySelectorAll('.register-switch button')].find(b=>b.textContent==='Cobrar pedido').click()")
    await until("document.querySelectorAll('.pickup-queue li button').length === 2")
    await evaluate("document.querySelector('.pq-tools input').focus()")
    await send('Input.insertText',{text:'0981123456'})
    await until("window.__calls.some(c=>c.name==='pos_find_pickups' && c.p.p_term==='0981123456') && document.querySelectorAll('.pickup-queue li button').length===2")
    await click('.pickup-queue li button')
    await until("document.querySelectorAll('.pickup-lines li').length===2")
    assert.ok(await evaluate("document.querySelector('.pickup-detail').innerText.includes('3 unidades') && document.querySelector('.pickup-detail').innerText.includes('4112')"))
    for (const width of [390,1366]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:845,deviceScaleFactor:1,mobile:width<700})
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
      if (process.argv.includes('--capturas')) {
        const shot=await send('Page.captureScreenshot',{format:'png'})
        await writeFile(join(scratch,'retiro-'+width+'.png'),Buffer.from(shot.data,'base64'))
      }
    }
    await evaluate("sessionStorage.setItem('qa-edit','1')")
    await click('.register-exact')
    await click('.pos-payment button.primary-button')
    await until("document.body.innerText.includes('El pedido cambió') && document.querySelector('.pickup-lines').innerText.includes('Producto reemplazado')")
    assert.equal(await evaluate("window.__calls.some(x=>x.name==='pos_checkout')"),false)
    await click('.pickup-header button')
    await click('.register-switch button:first-child')
    await scanPayAndPrint()
    await evaluate("document.querySelector('.pos-scan input').focus()")
    await send('Input.insertText',{text:'0012'})
    await click('.ticket-tools button:last-child')
    await until("document.querySelector('.ticket-result')")
    await evaluate("document.querySelector('.pos-ticket-search input').focus()")
    await send('Input.insertText',{text:'900187'})
    await click('.pos-ticket-search button')
    await until("document.querySelectorAll('dialog .ticket-item').length===2")
    await send('Emulation.setEmulatedMedia',{media:'print'})
    assert.ok(await evaluate("document.querySelectorAll('body > .pos-paper').length===1 && document.querySelector('.pos-paper').innerText.includes('35.000')"))
    if (process.argv.includes('--capturas')) {
      const clip=await evaluate("JSON.parse(JSON.stringify(document.querySelector('.pos-paper').getBoundingClientRect()))")
      const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:clip.x,y:clip.y,width:Math.ceil(clip.width),height:Math.ceil(clip.height),scale:2}})
      await writeFile(join(scratch,'ticket.png'),Buffer.from(shot.data,'base64'))
      const pdf=await send('Page.printToPDF',{paperWidth:80/25.4,paperHeight:(clip.height+25)/96,marginTop:0,marginLeft:0,marginRight:0,marginBottom:0})
      const bytes=Buffer.from(pdf.data,'base64')
      await writeFile(join(scratch,'ticket.pdf'),bytes)
      assert.equal(bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1)
    }
    await send('Emulation.setEmulatedMedia',{media:'screen'})
    await click('.ticket-toolbar button')
    assert.equal(await evaluate("document.querySelector('.pos-scan input').value"),'0012')
    await open('/admin/ventas')
    await until("location.pathname==='/login' && document.querySelector('input[type=password]')")
    await evaluate("sessionStorage.setItem('qa-profile','admin')")
    await send('Emulation.setDeviceMetricsOverride', {width:1060,height:900,deviceScaleFactor:1,mobile:false})
    await open('/admin/caja')
    await until("document.querySelector('.pos-terminal')")
    await click('.pos-terminal header button:last-child')
    await until("document.querySelector('.pos-new-sale') && !document.querySelector('.pos-new-sale').disabled")
    assert.ok(await evaluate("document.body.innerText.includes('Cerrar turno')"))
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
