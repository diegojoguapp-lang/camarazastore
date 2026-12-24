// Local regression with the production router and synthetic Supabase responses.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { transport as operations } from './operations-ui-fixtures.js'
import { transport as business } from './business-ui-fixtures.js'

const sampleMovements = [
  {id:'movement',sale_number:905,source_type:'sale',source_id:'ret-qa',amount:50000,movement_type:'sale_income',
    direction:'income',movement_operator:'Caja QA',order_creator:'Ventas QA',occurred_at:'2026-12-06T12:22:12Z',
    order_created_at:'2026-12-06T11:19:20Z',account_id:'a1',account:{id:'a1',name:'Efectivo'}},
  ...[[7,'income',210000],[7,'expense',85000],[8,'expense',400000],[9,'income',285000],[10,'expense',115000],[11,'income',345000]]
    .map(([day,direction,amount],i)=>({id:'sample-'+i,source_type:'manual',amount,direction,account_id:'a1',
      account:{id:'a1',name:'Efectivo'},description:direction==='income'?'Cobro en caja':'Pago registrado',
      movement_type:'manual_'+direction,occurred_at:'2026-12-'+String(day).padStart(2,'0')+'T14:00:00Z'}))
]

const backend = `
import { supabase as operations } from 'qa-operations'
import { supabase as business } from 'qa-business'
export const isSupabaseConfigured = true
const monthPrefix=new Date().toISOString().slice(0,7)
const trendRows=[[2,210000,95000,20],[9,285000,134000,5],[12,345000,157000,3]].map(([day,total_collected,camaraza_net_profit,quantity])=>({
  delivered_at:monthPrefix+'-'+String(day).padStart(2,'0')+'T13:00:00Z',total_collected,camaraza_net_profit,quantity,product_sale_price:total_collected-10000}))
const defaults=[['rent','Alquiler',900000,10],['loan','Cuota comercial',1450000,19],['light','Electricidad',350000,22],['other','Otros gastos',180000,null]].map(
  ([item_key,name,amount,due_by])=>({item_key,name,amount,due_by,revision:'qa-version',from_month:monthPrefix+'-01'}))
const entries=[{id:'p1',kind:'expense',item_key:'light',description:'Pago de electricidad',day:monthPrefix+'-05',amount:350000},
  {id:'p2',kind:'expense',item_key:'rent',description:'Pago parcial de alquiler',day:monthPrefix+'-08',amount:400000}]
const todayPY=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Asuncion'}).format(new Date())
const supplierQA={id:'sate',name:'Sate',is_active:true}
const stockQA=[
  ['a','Hidrolavadora portátil recargable SATE de 48 V con accesorios y maletín','A-ML8103',4,115000],
  ['b','Mini motosierra verde','A-TK881',0,75000],
  ['c','Mini masajeador portátil','EP-8133',12,80000]
].map(([id,name,model,available_stock_quantity,cost_price])=>({
  id,name,model,available_stock_quantity,cost_price,internal_status:'active',main_image_url:'/demo-ecopower.png',
  details:{sku:model,supplier:id==='c'?null:supplierQA}
}))
const qaLine=(i,n)=>({product_id:stockQA[i].id,product_name_snapshot:stockQA[i].name,quantity:n,line_cost_total:stockQA[i].cost_price*n})
const tradeTables={
  sales:[{id:'r1',sale_number:452,delivered_at:todayPY+'T14:52:00Z',status:'delivered_paid',sale_type:'reseller',
    product_sale_price:515000,product_cost:305000,reseller_commission:40000,camaraza_net_profit:170000,items:[qaLine(0,2),qaLine(1,1)]},
    {id:'r2',sale_number:451,delivered_at:todayPY+'T14:32:00Z',status:'delivered_paid',sale_type:'direct',
    product_sale_price:145000,product_cost:80000,reseller_commission:0,camaraza_net_profit:65000,items:[qaLine(2,1)]}],
  inventory_movements:[{product_id:'a',quantity_delta:1,movement_type:'manual_entry',created_at:todayPY+'T16:00:00Z'}],
  purchases:[{status:'draft',items:[{product_id:'a',quantity:1}]}],
  products:stockQA,product_admin_details:stockQA.map(p=>({...p.details,product_id:p.id})),suppliers:[supplierQA]
}
export const supabase = { ...operations, from(name) {
  if(name==='admin_movement_details' && location.pathname==='/admin/finanzas' && !location.search){
    const account={id:'a1',name:'Efectivo'}
    const rows=[
      {description:'Conteo de efectivo',movement_type:'cash_adjustment',source_type:'wallet_adjustment',
        wallet_kind:'total',amount:550000,direction:'expense',balance_before:11100000,balance_after:10550000,total_before:36100000,total_after:35550000},
      {description:'Cobro de pedido',movement_type:'sale_income',source_type:'sale',direction:'income',amount:1250000},
      {description:'Retiro personal',movement_type:'cash_adjustment',source_type:'wallet_withdrawal',wallet_kind:'out',direction:'expense',amount:185000},
      {description:'Transferencia',movement_type:'transfer_out',source_type:'transfer',transfer_id:'tr',direction:'expense',amount:1500000},
      {description:'Transferencia',movement_type:'transfer_in',source_type:'transfer',transfer_id:'tr',direction:'income',amount:1500000,account:{id:'a2',name:'Banco Itaú'},account_id:'a2'}
    ].map((r,i)=>({account,account_id:'a1',id:'hist'+i,occurred_at:todayPY+'T1'+(8-i)+':15:08Z',movement_operator:'Administración',...r}))
    const builder={select:()=>builder,order:()=>builder,gte:()=>builder,range:async()=>({data:rows})}
    return builder
  }
  if(['/admin/ganancias','/admin/reposicion'].includes(location.pathname) && tradeTables[name]){
    let rows=tradeTables[name]
    const builder={select:()=>builder,eq:()=>builder,order:()=>builder,in:()=>builder,gte:()=>builder,
      lt:(field,v)=>{rows=rows.filter(r=>r[field].slice(0,10)<v.slice(0,10));return builder},
      range:async()=>({data:rows}),then:resolve=>resolve({data:rows})}
    return builder
  }
  if(name==='expense_categories') {
    const builder={select:()=>builder,order:()=>builder,eq:()=>Promise.resolve({data:[{id:'cat',name:'Alquiler'}]})}
    return builder
  }
  const original=operations.from(name)
  if(name!=='sales')return original
  return {select(fields){
    if(!fields.includes('delivered_at,total_collected,camaraza_net_profit'))return original.select(fields)
    const builder={eq:()=>builder,gte:()=>builder,lt:()=>builder,order:()=>builder,range:async()=>({data:trendRows})}
    return builder
  }}
}, async rpc(name,args) {
  if(name==='pos_lookup_order' && Number(args.p_order)===1) return {data:{number:1,customer:'Cliente QA',amount:160000,ordered:new Date().toISOString(),delivery:0,waiting:true,revision:'r1',lines:[{name:'Avion QA',qty:1,price:160000,subtotal:160000}]}}
  if(name==='admin_flexible_sale') return {data:{today:todayPY,
    accounts:[{id:'a1',account_type:'cash',name:'Efectivo'},{id:'a2',account_type:'bank',name:'Banco'}],cash_id:'a1',bank_id:'a2',
    products:[{id:'p1',name:'Avion QA',retail_price:160000,available:0}],
    sale:args.p_id?{id:args.p_id,sale_number:1,commercial:'confirmed',logistics:'unprepared',financial:'pending',paid:0,payment_method:'cash',
      items:[{product_id:'p1',quantity:1,unit_sale_price:160000,product_name_snapshot:'Avion QA'}]}:null}}
  if(name==='admin_save_flexible_sale'){window.savedFlex=args;return {data:args.p_body.override?{id:'s0',number:1,balance:0}:{confirm:['Sin preparar']}}}
  if(name==='delivery_board')return {data:{}}
  if(name==='dispatch_options')return {data:{now:todayPY+'T08:00:00-03:00',zones:[{city:'Luque',zone:1,price:15000}]}}
  if(name==='pos_find_with_photo' && args.p_term==='Avion')return {data:[{product_id:'p1',name:'Avion QA',code:'123',price:160000,available:0}]}
  if(location.pathname==='/admin/finanzas' && name==='get_financial_account_balances'){
    return {data:[
      {id:'a1',name:'Efectivo',account_type:'cash',is_cash_account:true,is_active:true,current_balance:10550000},
      {id:'a2',name:'Banco Itaú',account_type:'bank',is_active:true,current_balance:21500000},
      {id:'a3',name:'Ueno Bank',account_type:'bank',is_active:true,current_balance:3500000}
    ]}
  }
  if(location.pathname==='/admin/finanzas' && name==='admin_drawer_funds')return {data:[{account_id:'a1',account_total:10550000,in_drawer:300000,uses_float:true}]}
  if(name==='admin_record_wallet'){
    window.testWallet=args
    return {data:'a1'}
  }
  if(name==='get_admin_business_report' && location.pathname==='/admin/ganancias') {
    const current=args.p_to===todayPY
    return {data:{date_from:args.p_from,date_to:args.p_to,delivered_count:current?2:0,
      operating_profit:current?235000:0,expenses:current?35000:0,net_profit:current?200000:0}}
  }
  if(name==='admin_reseller_statistics') {
    const monthly=args.p_period==='month'
    const weekly=args.p_period==='week'
    const names=['Ana Díaz','Lucas Giménez','Carolina Rodríguez de San Lorenzo','Raúl García']
    const rows=Array.from({length:14},(_,i)=>{
      const count=!monthly && i<4 ? [4,6,3,1][i] : 0
      const gross=count*290000
      return {id:'seller-'+i,registered:true,is_active:i!==4,full_name:names[i]||'Persona '+i,reseller_code:'REV-00'+(12+i),
        phone:'099100000'+i,city:'Asunción',email:'qa'+i+'@example.com',orders:count,units:count*2,gross,
        earned:count*65000,cost:count*135000,shipping:count*10000,net:count*80000,pending:count*5000}
    })
    if (weekly) return {data:{rows,first:'2026-12-14',last:'2026-12-15',trend:{0:1740000,1:2320000}}}
    return {data:{rows,first:monthly?'2026-12-01':'2026-07-22',last:'2026-12-15',
      trend:monthly?{}:{0:580000,1:1160000,2:290000,3:1450000,4:580000}}}
  }
  if(name==='seller_space') return {data:args.action==='summary'?{name:'Persona QA',lessons:[],requests:0}:[]}
  if(name==='billing_desk') {
    const buyer={type:'ci',name:'Cliente de prueba',document:'1234567'}
    const order={number:11,channel:'Mayorista',saleStatus:'delivered_paid',date:'2026-12-10T14:16:30Z',name:buyer.name,status:'todo',
      total:110000,items:[{item:'qa',qty:1,price:110000,amount:110000,rate:10,name:'Ejemplo de producto'}],admin:true,issuer:{},buyer,canSimulate:true}
    return {data:({list:[order,{...order,number:12,name:'Comprador con nombre largo de prueba',channel:'Reventa',status:'preview',vat:{total:10000}}],
      read:order,settings:{},rates:[{name:'Ejemplo de producto',rate:null,id:'qa'}],
      simulate:{...order,id:'123-demo',vat:{five:0,ten:10000,total:10000,exempt:0},createdAt:order.date}})[args.action]}
  }
  if(name==='admin_monthly_finance_plan') {
    window.__qaPlanReads=(window.__qaPlanReads || 0)+1
    const items=JSON.parse(sessionStorage.getItem('qa-plan-'+args.p_month)||JSON.stringify(defaults))
    return {data:{today:monthPrefix+'-12',orders:3,revenue:840000,contribution:386000,items,entries}}
  }
  if(name==='admin_finance_month_insights') return {data:{
    today:monthPrefix+'-12',treasury:600000,managed:entries.filter(e=>e.id==='plan-payment').map(e=>e.id),
    products:[{id:'p1',name:'Parlante portátil',units:5,gross:425000,profit:230000,stock:2,units30:10,active:true},
      {id:'p2',name:'Auricular',units:3,gross:255000,profit:112000,stock:0,units30:9,active:true},
      {id:'p3',name:'Lámpara LED',units:20,gross:130000,profit:44000,stock:5,units30:20,active:true}],
    channels:[{channel:'Caja',orders:2,gross:555000,profit:274000,returns:0},{channel:'Tienda web',orders:1,gross:255000,profit:112000,returns:1}]}}
  if(name==='admin_set_monthly_payment') {
    if(args.p_paid) entries.push({id:'plan-payment',kind:'expense',item_key:args.p_key,description:'Pago de prueba',day:args.p_day,amount:args.p_expected})
    else {const pos=entries.findIndex(e=>e.id==='plan-payment'); if(pos>=0)entries.splice(pos,1)}
    return {data:null}
  }
  if(name==='admin_save_finance_plan_item') {
    const key='qa-plan-'+args.p_month
    const items=JSON.parse(sessionStorage.getItem(key)||JSON.stringify(defaults)).filter(item=>item.item_key!==args.p_key)
    items.push({item_key:args.p_key,from_month:args.p_month,revision:'qa-version',name:args.p_name,
      amount:args.p_amount,due_from:args.p_from,due_by:args.p_by})
    sessionStorage.setItem(key,JSON.stringify(items))
    return {data:null}
  }
  if(name==='get_retail_catalog_v3') return {data:[{id:'p1',name:'Producto de prueba',retail_price:50000}]}
  if(name==='web_order_options') {
    if(args.p_action==='settings') return {data:{accounts:[{id:'a1',name:'Efectivo',account_type:'cash'},{id:'b1',name:'Banco QA',account_type:'bank'}]}}
    if(args.p_action==='orders') return {data:sessionStorage.getItem('qa-resale') ? [{sale_number:906,customer:'Retiro QA',phone:'0981000000',
      status:'confirmed',created_at:new Date().toISOString(),total:120000,reseller:'Andrea QA',fulfillment_type:'pickup'}] : []}
    const direct=args.p_data.channel==='direct'
    return {data:[{id:args.p_data.ids?.[0] || 'toy',name:direct?'Producto de prueba':'Auto a control remoto de prueba',
      admin_details:{sku:'QA-01',publish_to_retail:true,retail_price:50000},suggested_price:55000,wholesale_price:45000,
      trade_price:40000,available_stock_quantity:3,main_image_url:'/demo-ecopower.png'}]}
  }
  if(name==='web_resale_search') return {data:[{id:'rev-qa',name:'Andrea QA',code:'REV-0099'}]}
  if(name==='web_save_order') {
    if(args.p_payload.fulfillment_type!=='pickup'){
      sessionStorage.setItem('qa-delivery',JSON.stringify(args.p_payload))
      return {data:907}
    }
    if(args.p_payload.sale_type==='direct'){
      sessionStorage.setItem('qa-pickup',JSON.stringify(args))
      return {data:905}
    }
    const prior=JSON.parse(sessionStorage.getItem('qa-resale'))
    if (!prior) {
      sessionStorage.setItem('qa-resale',JSON.stringify(args))
      return {error:{message:'Conexión interrumpida'}}
    }
    if(JSON.stringify(args)!==JSON.stringify(prior)) throw Error('Pedido duplicado')
    return {data:906}
  }
  if(name==='pos_lookup_order' && Number(args.p_order)===906) {
    return {data:{number:906,customer:'Retiro QA',amount:120000,ordered:new Date().toISOString(),delivery:0,
      lines:[{name:'Auto a control remoto de prueba',qty:2,price:60000,subtotal:120000}]}}
  }
  if(name==='pos_pickup_queue') {
    const order=JSON.parse(sessionStorage.getItem('qa-pickup'))
    return {data:[
      {number:906,kind:'RE',customer:'Retiro QA',reseller:'Andrea QA',action:'collect',product:'2 × Auto QA',amount:120000,ordered:new Date().toISOString()},
      {number:907,kind:'MA',customer:'Mayorista QA',action:'prepaid',product:'1 × Auto QA',amount:1000000,ordered:new Date().toISOString()},
      ...(order?[{number:905,kind:'MI',customer:order.p_payload.customer_name,action:'collect',product:'1 × Producto de prueba',amount:50000,ordered:new Date().toISOString()}]:[])
    ]}
  }
  if(name==='pos_resale_products') return {data:[{product_id:'rp1',name:'Auto QA',code:'98765',base:45000,price:55000}]}
  if(name==='pos_find_pickups') {
    const order=JSON.parse(sessionStorage.getItem('qa-pickup'))
    return {data:order && args.p_mode==='phone' && args.p_term===order.p_payload.customer_phone
      ? [{number:905,amount:50000,product:'Producto de prueba',customer:order.p_payload.customer_name,ordered:new Date().toISOString()}] : []}
  }
  if(name==='pos_lookup_order' && Number(args.p_order)===905) {
    const order=JSON.parse(sessionStorage.getItem('qa-pickup'))
    return {data:{number:905,customer:order.p_payload.customer_name,amount:50000,ordered:new Date().toISOString(),delivery:0,
      lines:[{name:'Producto de prueba',qty:1,price:50000,subtotal:50000,main_image_url:'/demo-ecopower.png',sku:'123',model:'XYZ'}]}}
  }
  if(name === 'cashier_register') {
    if(args.p_action==='open') sessionStorage.removeItem('qa-closed')
    return {data:{state:sessionStorage.getItem('qa-closed')?'closed':'open',id:'turn-qa',account:'Caja de prueba'}}
  }
  if(name === 'pos_find_with_photo') return {data:[{product_id:'p1',name:'Producto de prueba',code:'123',price:50000,main_image_url:'/demo-ecopower.png'}]}
  if(name === 'pos_checkout') {
    const body=args.p_body
    if(body.channel==='reseller') {
      if(body.reseller!=='rev-qa'||body.customer!=='Visita QA'||body.expected!==60000||body.items[0].base!==45000||
        body.items[0].quoted!==60000||body.tender!==60000) throw Error('Datos incorrectos de reventa')
      return {data:{number:908,at:new Date().toISOString(),channel:'reseller',client_code:'RE',register:'Caja QA',
        lines:[{name:'Auto QA',qty:1,price:60000,subtotal:60000}],total:60000,bank:0,cash:60000,tender:60000,change:0}}
    }
    if(body.channel==='pickup') {
      if(body.order===906 && body.expected===120000 && body.tender===120000) {
        return {data:{number:906,at:new Date().toISOString(),channel:'pickup',client_code:'RE',register:'Caja QA',
          lines:[{name:'Auto a control remoto de prueba',qty:2,price:60000,subtotal:120000}],total:120000,bank:0,cash:120000,tender:120000,change:0}}
      }
      if(body.order!==905 || body.expected!==50000) throw Error('Pedido equivocado')
      return {data:{number:905,at:new Date().toISOString(),channel:'pickup',client_code:'MI',register:'Caja QA',lines:[{name:'Producto de prueba',qty:1,price:50000,subtotal:50000}],total:50000,bank:0,cash:50000,tender:50000,change:0}}
    }
    return {data:{number:901,at:body.confirmed_at,lines:[{name:'Producto de prueba',price:50000,qty:2,subtotal:body.expected}],
      bank:body.bank,total:body.expected,cash:0,client_code:'MI',register:'Caja de prueba',
      transfer_slip:{amount:body.bank,at:body.confirmed_at,bank:'Banco QA',payer:body.payer,reference:body.reference}}}
  }
  if(name === 'trade_catalog') return {data:[{id:'p1',name:'Auto QA',price:45000,available:2}]}
  if(name==='admin_commission_week') {
    const dateAfter=n=>{const d=new Date(args.p_week+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
    const paid=sessionStorage.getItem('qa-week-payment')===args.p_week
    const people=[{id:'seller-1',name:'Alba QA',code:'REV-01',sold:100000,earned:30000,orders:1,paid:paid?30000:0,due:paid?0:30000},
      {id:'seller-2',name:'Celia QA',code:'REV-02',sold:50000,earned:12000,orders:1,paid:0,due:12000}]
      .map(p=>({...p,free_gross:p.due,deduction:0})).sort((a,b)=>b.due-a.due)
    return {data:{start:args.p_week,end:dateAfter(6),payment_day:dateAfter(7),people:people.filter(p=>!args.p_reseller || args.p_reseller===p.id),
      lines:[{sale_id:'order',sale_number:123,item_id:'item',product:'Parlante QA',qty:2,sold:100000,earned:30000,delivered_at:args.p_week+'T17:00Z',state:paid?'paid':'available'}],
      recipient:['Banco QA','cuenta QA','Titular QA',null],review:'revisado'}}
  }
  if(name==='admin_pay_weekly_commission') {
    if(args.p_review!=='revisado' || args.p_expected!==30000 || args.p_account!=='a2' || args.p_reseller!=='seller-1')throw Error('Pago de prueba incorrecto')
    if(sessionStorage.getItem('qa-week-payment')===args.p_week)throw Error('Pago repetido')
    sessionStorage.setItem('qa-week-payment',args.p_week);return {data:'payment-id'}
  }
  if(['admin_ensure_commission_batches','admin_get_reseller_commission_overview','admin_get_sunday_commission_warnings'].includes(name)) return {data:[]}
  if(name==='admin_set_commission_calendar') { window.__calendarChange=args; return {data:null} }
  if(name === 'admin_drawer_funds') return {data:[]}
  if(name === 'get_admin_finance_dashboard') return {data:{month_income:840000,month_expense:750000,month_net_profit:-364000}}
  if(name === 'get_admin_business_dashboard') return business.rpc(name,args)
  if(name === 'admin_commission_balances_v2') return {data:[{available:120000}]}
  if(name === 'admin_catalog_search' || name === 'admin_business_search') return {data: args.p_term === 'cliente externo' ?
    [{result_type:'Cliente',result_id:'qa',path:'/admin/clientes/qa',title:'Cliente de prueba',subtitle:'Ficha'}] : []}
  return operations.rpc(name,args)
} }
`
const server = await createServer({configFile:false, envDir:false, cacheDir:'node_modules/.vite-admin-workspace-qa', plugins:[{
  name:'admin-browser-fixtures',enforce:'pre',
  resolveId(id) {
    if (id.endsWith('/supabase')) return '\0qa-backend'
    if (id.startsWith('qa-')) return '\0' + id
  },
  load(id) {
    if (id==='\0qa-backend') return backend
    if (id==='\0qa-operations') return operations.replace("role:'reseller'", "role:sessionStorage.getItem('qa-role') || 'admin'")
        .replace('financial_movements:[]', 'financial_movements:[],admin_movement_details:'+JSON.stringify(sampleMovements))
        .replace('const tables={sales:rows', "const tables={products:[{id:'bb000000-0000-0000-0000-000000000002',name:'Producto de prueba',internal_status:'active',admin_details:{publish_to_retail:true,retail_price:50000}}],sales:rows")
        .replace("operation_date:day", "operation_date:day,created_at:day+'T14:30:00Z'")
        .replace('cash_sessions:[]', "cash_sessions:sessionStorage.getItem('qa-noturn')?[]:[{id:'turn-qa',status:'open',opened_by:'r1',account:{name:'Efectivo'}}]")
    if (id==='\0qa-business') return business
  }
},react()],server:{host:'127.0.0.1',port:0}})
await server.listen()
const origin='http://127.0.0.1:' + server.httpServer.address().port
const profile = await mkdtemp(join(tmpdir(), 'camaraza-admin-edge-'))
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
  const errors = []
  ws.onmessage = ({ data }) => {
    const reply = JSON.parse(data)
    if (reply.method === 'Runtime.exceptionThrown') errors.push(reply.params.exceptionDetails.exception?.description || reply.params.exceptionDetails.text)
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
    throw new Error('No se cumplió: ' + expression + '\n' + errors.join('\n') + '\n' + await evaluate("JSON.stringify({focus:document.activeElement?.tagName,focusClass:document.activeElement?.className,dialog:document.querySelector('dialog[open]')?.className,text:document.body.innerText.slice(0,800)})"))
  }
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const open = path => send('Page.navigate', { url: origin + path })
  await send('Runtime.enable',{})
  await send('Network.enable',{})
  await send('Network.setBlockedURLs',{urls:['https://*']})
  const type = (selector,value) => evaluate(`(() => { const input=document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});
    input.dispatchEvent(new Event('input',{bubbles:true})); })()`)
  async function press(key, modifiers = 0) {
    await send('Input.dispatchKeyEvent',{type:'keyDown',key,modifiers,windowsVirtualKeyCode:key==='Escape'?27:undefined})
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,modifiers,windowsVirtualKeyCode:key==='Escape'?27:undefined})
  }
  const btn=text=>evaluate('Array.from(document.querySelectorAll("button")).find(e=>e.innerText.includes('+JSON.stringify(text)+')).click()')
  const fit=async (label,width)=>{const [actual,windowSize]=await evaluate("[document.documentElement.scrollWidth,innerWidth]");assert.ok(actual<=windowSize+1,label+' at '+width+' scroll width '+actual)}
  for(const width of [1366,390,320]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:862,deviceScaleFactor:1,mobile:width<700})
    await open('/admin/caja?pedido=1')
    await until("document.querySelector('.pickup-lines') && document.querySelector('.pos-payment button.primary-button')")
    await fit('Caja',width)
    await btn('Cobrar sin entregar')
    await until("document.querySelector('.fxs-submit button')?.innerText.includes('Cobrar sin entregar')")
    await click('.fxs-head button')
    await btn('Editar pedido')
    await until("document.querySelector('.fxs-submit button')?.innerText.includes('Guardar cambios')")
    await click('.fxs-head button')
    await btn('Registrar pago parcial')
    await until("document.querySelector('.fxs-submit b')?.innerText==='0 Gs.'")
    await click('.fxs-head button')
    await btn('Entregar sin cobrar')
    await until("document.querySelector('.fxs-submit button')?.innerText.includes('Entregar sin cobrar')")
    await click('.fxs-head button')
    await evaluate("(()=>{const el=document.querySelector('.pos-payment select');el.value='transfer';el.dispatchEvent(new Event('change',{bubbles:true}))})()")
    await until("document.querySelector('.pos-transfer-fields')")
    await type('.pos-transfer-fields input[maxlength]','Cliente QA')
    await click('.pos-payment button.primary-button')
    await until("document.querySelector('.fxs-submit button')")
    await click('.fxs-submit button')
    await until("document.querySelector('.fxs-error')?.innerText.includes('transferencia')")
    assert.equal(await evaluate('Boolean(window.savedFlex)'),false)
    await click('.fxs-head button')
    await click('.pos-bank-check input')
    await click('.pos-payment button.primary-button')
    await until("document.querySelector('.fxs-submit button')?.innerText.includes('Cobrar y entregar')")
    await click('.fxs-submit button')
    await until("document.querySelector('.fxs-submit button')?.innerText.includes('Continuar igualmente')")
    const body=await evaluate('window.savedFlex.p_body')
    assert.equal(body.method,'transfer')
    assert.equal(body.amount,160000)
    assert.equal(body.transferConfirmed,true)
    assert.equal(body.action,'both')
    assert.equal(body.id,'s0')
    await click('.fxs-submit button')
    await until("document.querySelector('.pos-notice')?.innerText.includes('guardado')")
    await btn('Venta de mostrador')
    await until("document.querySelector('.pos-scan')")
    await type('.pos-scan input','Avion')
    await until("document.querySelector('.register-results button')")
    await click('.register-results button')
    await until("document.querySelector('.pos-payment .register-admin-warning')")
    await click('.pos-payment button.primary-button')
    await until("document.querySelector('.fxs-submit b')?.innerText.includes('160.000')")
    await type('.fxs input[type=date]','2026-12-15')
    await click('.fxs-submit button')
    await until("document.querySelector('.fxs-submit button')?.innerText.includes('Continuar igualmente')")
    const earlier=await evaluate('window.savedFlex')
    assert.equal(earlier.p_body.id,null)
    assert.equal(earlier.p_body.day,'2026-12-15')
    assert.equal(earlier.p_body.items[0].product_id,'p1')
    await click('.fxs-submit button')
    await until("!document.querySelector('.fxs') && !document.querySelector('.rs-cart tbody tr')")
    assert.equal(await evaluate('window.savedFlex.p_key'),earlier.p_key)
    assert.equal(await evaluate('window.savedFlex.p_body.override'),true)
    await evaluate("sessionStorage.setItem('qa-noturn','x');localStorage.removeItem('camaraza.pos.turn-qa')")
    await open('/admin/caja?pedido=1')
    await until("document.querySelector('.register-order-search .register-any-row')")
    await fit('No turn',width)
    await btn('+ Venta rápida')
    await until("document.querySelector('.fxs-search input')")
    await click('.fxs-head button')
    await click('.register-order-search .register-any-row button.primary-button')
    await until("document.querySelector('.fxs-submit button')")
    await click('.fxs-head button')
    await evaluate("sessionStorage.removeItem('qa-noturn')")
    await open('/admin/ventas')
    await until("document.querySelector('.sales-workspace tbody button[aria-haspopup]')")
    await fit('Ventas',width)
    await click('.sales-workspace tbody button[aria-haspopup]')
    await until("document.querySelector('.fxs-submit button')")
    await click('.fxs-head button')
    await open('/admin/operacion')
    await until("document.querySelector('.op-order') && document.querySelector('.day-heading button[aria-haspopup]')")
    await fit('Operacion',width)
    await click('.op-order')
    await until("document.querySelector('.day-detail button[aria-haspopup]')")
    await fit('Detalle',width)
    await click('.day-detail button[aria-haspopup]')
    await until("document.querySelector('.fxs-submit button')")
    await click('.fxs-head button')
    console.log('Caja flexible, transferencia verificada, ventas sin stock ni turno, edición y operación diaria a '+width+'px.')
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1366,height:860,deviceScaleFactor:1,mobile:false})
  await evaluate("sessionStorage.setItem('qa-role','cashier')")
  await open('/admin/caja?pedido=1')
  await until("document.querySelector('.pickup-lines') && document.querySelector('.pos-payment button.primary-button')?.disabled")
  assert.ok(await evaluate("document.querySelector('.register-hint').textContent.includes('preparado')"))
  assert.equal(await evaluate("document.body.innerText.includes('Editar pedido') || document.body.innerText.includes('+ Venta rápida')"),false)
  await evaluate("sessionStorage.removeItem('qa-role');localStorage.removeItem('camaraza.pos.turn-qa')")
  assert.deepEqual(errors,[])
  console.log('Los cajeros sin rol de administración mantienen sus restricciones.')
  if (!process.argv.includes('--flex')) {
  for (const width of [320,390,768,1366]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:860,deviceScaleFactor:1,mobile:width<700})
    await open('/admin/ganancias')
    await until("document.querySelector('.dt-result strong')?.textContent.includes('200.000')")
    assert.equal(await evaluate("document.querySelectorAll('.dt-profit tbody tr').length"),2)
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Ganancias '+width)
    await writeFile(join(profile,'ganancias-'+width+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
    await type('.dt-search input','452')
    await until("document.querySelectorAll('.dt-profit tbody tr').length===1")
    await click('.dt-period button:nth-child(2)')
    await until("document.querySelector('.dt-empty')?.textContent.includes('No hubo ventas')")
    await click('.dt-period button:last-child')
    await until("document.querySelector('.dt-dates input')")
    await click('.dt-dates .primary-button')
    await until("location.search.includes('periodo=custom')")
    await open('/admin/reposicion')
    await until("document.querySelectorAll('.dt-group').length===2")
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Reposición '+width)
    await writeFile(join(profile,'reposicion-'+width+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
    await evaluate("(() => { const supplier=document.querySelector('.dt-filters select');supplier.value='sate';supplier.dispatchEvent(new Event('change',{bubbles:true})) })()")
    await until("document.querySelectorAll('.dt-group').length===1 && document.querySelector('.dt-group h2').innerText.includes('Sate')")
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.dt-summary dd'),n=>n.innerText)"),['3','1','1','75.000 Gs.'])
    await click('.dt-check input')
    await until("document.querySelectorAll('.dt-stock tbody tr').length===1")
    await click('.dt-stamp button')
    await until("document.querySelector('.dt-stamp button:enabled') && document.querySelector('.dt-check input')?.checked && document.querySelector('.dt-filters select')?.value==='sate'")
    await click('.dt-group .primary-button')
    await until("document.querySelector('.mc-purchase-form select')?.value==='sate'")
    assert.equal(await evaluate("document.querySelector('.mc-purchase-form .ax-sale-item-row input').value"),'1')
    assert.ok(await evaluate("document.querySelector('.mc-purchase-form').innerText.includes('Mini motosierra') && !document.querySelector('.mc-purchase-form').innerText.includes('Hidrolavadora')"))
    await press('Escape')
    await open('/admin/revendedores')
    await until("document.querySelector('.rv-value')?.textContent.includes('4.060.000')")
    assert.equal(await evaluate("document.querySelector('.rv-period select').value"),'week')
    assert.equal(await evaluate("document.querySelector('.rv-date span').innerText"),'Lunes 14/12/2026 al domingo 20/12/2026')
    assert.equal(await evaluate("document.querySelector('.rv-curve input').max"),'1')
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Ancho de revendedores '+width)
    assert.equal(await evaluate("document.querySelector('.rv-entry strong').textContent"),'Lucas Giménez')
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.rv-metrics b'),el=>el.textContent)"),['14','4','28'])
    await writeFile(join(profile,'revendedores-'+width+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click('.rv-action')
    await until("document.querySelector('#rv-formula:not([hidden])')?.innerText.includes('1.120.000')")
    await click('.rv-entry')
    await until("document.querySelector('.rv-profile a[href*=seller-1]')")
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Desglose de revendedores '+width)
    await type('.rv-ctrl input','diaz')
    await until("document.querySelectorAll('.rv-entry').length===1 && document.querySelector('.rv-entry strong').textContent==='Ana Díaz'")
    await type('.rv-ctrl input','inexistente')
    await until("document.querySelector('.rv-empty')")
    await evaluate("document.querySelector('.rv-period select').value='month'; document.querySelector('.rv-period select').dispatchEvent(new Event('change',{bubbles:true}))")
    await until("document.querySelector('.rv-no-sales') && document.querySelectorAll('.rv-entry').length===10")
    await click('.rv-paging button:last-child')
    await until("document.querySelectorAll('.rv-entry').length===4")
    await open('/admin/revendedores?periodo=history')
    await until("document.querySelector('.rv-curve input')")
    assert.equal(await evaluate("document.querySelector('.rv-period select').value"),'history')
    await evaluate("document.querySelector('.rv-ctrl select').value='none'; document.querySelector('.rv-ctrl select').dispatchEvent(new Event('change',{bubbles:true}))")
    await until("document.querySelector('.rv-paging span')?.textContent.includes('de 10 revendedores')")
    assert.ok(await evaluate("document.querySelector('.rv-value').textContent.includes('4.060.000')"),'El filtro del directorio no modifica el total del canal')
    await open('/admin/facturacion')
    await until("document.querySelector('.bill-rows button')")
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Ancho de facturación '+width)
    await writeFile(join(profile,'billing-'+width+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    assert.ok(await evaluate("document.querySelector('.bf-stats').textContent.includes('110.000')"))
    await click('.bf-stats button:nth-child(2)')
    await until("document.querySelectorAll('.bill-rows button').length===1")
    assert.ok(await evaluate("document.querySelector('.bill-rows button').textContent.includes('#12')"))
    await click('.bf-stats button:nth-child(2)')
    await until("document.querySelectorAll('.bill-rows button').length===2")
    await click('.bill-heading .bf-example')
    await until("document.querySelector('.bill-summary')?.textContent.includes('15.000')")
    await click('.bill-dialog .bill-main')
    await until("document.querySelector('.bill-print')?.textContent.includes('SIN VALOR FISCAL')")
    await send('Emulation.setEmulatedMedia',{media:'print'})
    assert.ok(await evaluate("getComputedStyle(document.querySelector('.bill-print')).display==='block' && getComputedStyle(document.querySelector('#root')).display==='none'"))
    await send('Emulation.setEmulatedMedia',{media:'screen'})
    await press('Escape')
    await until("!document.querySelector('.bill-dialog')")
    await click('.bill-rows button')
    await until("document.querySelector('.bf-preview .bf-receipt')?.textContent.includes('10.000')")
    await click('.bf-panel-title button')
    await until("document.querySelector('.bf-enlarged[open]')")
    await press('Escape')
    await until("!document.querySelector('.bf-enlarged')")
    if (width<1101) {
      await click('.bf-back')
      await until("document.querySelector('.bill-rows button')")
      await click('.bill-rows button')
      await until("document.querySelector('.bf-preview .bf-cta button')")
    }
    await click('.bf-preview .bf-cta button')
    await until("document.querySelector('.bill-summary')?.textContent.includes('10.000')")
    assert.ok(await evaluate("document.querySelector('.bill-dialog').scrollWidth<=document.querySelector('.bill-dialog').clientWidth+1"),'Ancho ficha '+width)
    await writeFile(join(profile,'invoice-'+width+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
    await click('.bill-dialog .bill-main')
    await until("document.querySelector('.bill-paper')?.textContent.includes('SIM-123-DEMO')")
    await press('Escape')
    await until("!document.querySelector('.bill-dialog')")
    if (width<1101) {
      await until("document.querySelector('.bf-back')")
      await click('.bf-back')
    }
    await click('.bill-tabs button:nth-child(2)')
    await until("document.querySelector('.bill-rates input')")
    await click('.bill-tabs button:nth-child(3)')
    await until("document.querySelector('.bill-settings input')")
    await open('/admin/meta-mensual')
    await until("document.querySelector('.target-card .bigvalue')")
    const overflow=await evaluate("document.documentElement.scrollWidth<=innerWidth+1 ? [] : [...document.querySelectorAll('.fin-workspace *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1 && !el.parentElement?.closest('.ins-scroll,.pace-sheet-scroll,.ax-table-wrap')).map(el=>[el.tagName,el.className,Math.round(el.getBoundingClientRect().right)]).slice(0,28)")
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),'Meta mensual overflow '+width+' '+JSON.stringify(overflow))
    await until("document.querySelector('.fin-line') && document.querySelector('.checklist s')?.textContent==='Electricidad'")
    const capture = async name => {
      await evaluate("document.getAnimations().forEach(animation=>{if(animation.effect.getComputedTiming().endTime<1000)animation.finish()})")
      const shot=await send('Page.captureScreenshot',{format:'png'})
      await writeFile(join(profile,name+'-'+width+'.png'),Buffer.from(shot.data,'base64'))
    }
    await capture('meta')
    await until("document.querySelector('.pace-board .unit-goal')?.innerText.includes('Faltan 17 unidades')")
    assert.equal(await evaluate("document.querySelectorAll('.byday .unit-track .sold').length"),3)
    await click('.byday .switches button:nth-child(2)')
    await until("document.querySelector('.day-stats b')?.textContent==='3 unidades'")
    await click('.byday .dailybars button:nth-child(2)')
    await until("document.querySelector('.byday .unit-goal.achieved')?.innerText.includes('Meta cumplida')")
    await click('.byday .dailybars button:nth-child(12)')
    await click('.byday .switches button:last-child')
    await until("document.querySelector('.day-stats b')?.textContent.includes('157.000')")
    await click('.byday .dailybars button:nth-child(9)')
    await until("document.querySelector('.day-stats b')?.textContent.includes('134.000')")
    await click('.target-card .switches button:last-child')
    await until("document.querySelector('.target-card .switches button:last-child')?.getAttribute('aria-pressed')==='true'")
    if (width === 1366) {
      const choose = (selector,label) => evaluate('Array.from(document.querySelectorAll('+JSON.stringify(selector)+')).find(b=>b.textContent==='+JSON.stringify(label)+').click()')
      await until("document.querySelector('.ins-calendar')?.innerText.includes('12 de 31') && document.querySelector('.reserve-info')?.textContent.includes('600.000')")
      await until("document.querySelector('.ins-panel tbody tr:first-child')?.innerText.includes('Parlante')")
      await choose('.ins-panel .switches button','Stock')
      await until("document.querySelector('.ins-panel tbody tr:first-child')?.innerText.includes('Agotado')")
      await choose('.ins-panel .switches button','Canales')
      await until("document.querySelector('.ins-leader')?.innerText.includes('274.000')")
      const panel=await evaluate("(() => {const r=document.querySelector('.ins-panel').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()")
      const channelCapture=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:panel})
      await writeFile(join(profile,'canales-finanzas.png'),Buffer.from(channelCapture.data,'base64'))
      await choose('.ins-panel .switches button','Productos')
      await click('.checklist li:first-child .pay-row')
      await until("document.querySelector('dialog[open] input[type=date]') && document.querySelectorAll('dialog select')[2]?.options.length>1")
      for(const index of [1,2]) await evaluate('(()=>{const s=document.querySelectorAll("dialog select")['+index+'];s.selectedIndex=1;s.dispatchEvent(new Event("change",{bubbles:true}))})()')
      await click('dialog form button')
      await until("!document.querySelector('dialog[open]') && document.querySelector('.checklist li:first-child s')?.textContent==='Alquiler'")
      await click('.checklist li:first-child .pay-row')
      await until("document.querySelector('dialog[open] form')?.innerText.includes('500.000')")
      await click('dialog form button')
      await until("!document.querySelector('dialog[open]') && !document.querySelector('.checklist li:first-child s')")
      await until("document.querySelector('.pace-stats')?.innerText.includes('335.000')")
      await click('.heading .primary')
      await until("document.querySelector('dialog[open] .pace-scenario')")
      await type('.pace-scenario label:first-of-type input','50')
      await until("document.querySelector('.pace-sim-result')?.innerText.includes('Alcanzarías la meta')")
      await press('Escape')
      await until("!document.querySelector('dialog[open]')")
      await choose('.pace-periods button','7 días')
      await until("document.querySelector('.pace-sheet tbody')?.children.length===7")
      const reads=await evaluate("window.__qaPlanReads")
      await evaluate("(() => {const now=Date.now; Date.now=()=>now()+61000; try {document.dispatchEvent(new Event('visibilitychange'))} finally {Date.now=now}})()")
      await until('window.__qaPlanReads>'+reads+" && document.querySelector('.pace-periods button[aria-pressed=true]')?.textContent==='7 días'")
      const area=await evaluate("(() => {const r=document.querySelector('.pace-board').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()")
      const board=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:area})
      await writeFile(join(profile,'tablero-diario.png'),Buffer.from(board.data,'base64'))
      await choose('.pace-periods button','Mañana')
      await until("document.querySelector('.pace-modes button:last-child').getAttribute('aria-pressed')==='true' && document.querySelector('.pace-sheet').innerText.includes('Venta requerida')")
      await choose('.pace-periods button','30 días')
      await until("document.querySelector('.pace-more')?.textContent.includes('30 días')")
      await click('.pace-more')
      assert.equal(await evaluate("document.querySelectorAll('.pace-sheet tbody tr').length"),30)
      await choose('.pace-periods button','Hasta fin de semana')
      await choose('.pace-periods button','Hasta fin de mes')
      await choose('.pace-periods button','Pasado mañana')
      await choose('.pace-modes button','Vendido')
      await until("document.querySelector('.pace-board')?.innerText.includes('todavía no comenzó')")
      await click('.pace-days button[data-level="3"]')
      await until("document.querySelector('.pace-sheet') && document.querySelector('.pace-modes button:first-child').getAttribute('aria-pressed')==='true'")
      await until("document.querySelector('.pace-board .unit-goal.achieved')?.innerText.includes('20 / 20 unidades')")
      await choose('.pace-periods button','Hoy')
      const bottom = await evaluate("Math.ceil(document.querySelector('.bills').getBoundingClientRect().bottom + scrollY + 20)")
      const full = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
        clip:{x:0,y:0,width,height:bottom,scale:1}})
      await writeFile(join(profile,'meta-completa.png'),Buffer.from(full.data,'base64'))
      await click('.fin-trend .fin-switch button:last-child')
      await until("document.querySelector('.fin-trend-number b')?.textContent.includes('840.000')")
      await click('.bills .switches button:last-child')
      assert.equal(await evaluate("document.querySelectorAll('.checklist li').length"),1)
      await click('.bills .switches button:first-child')
      await click('.bills .outline')
      await until("document.querySelector('dialog[open] form')")
      await type('dialog input[maxlength]','Cuota de prueba')
      await type('dialog input[min="0"]','40000')
      await click('dialog form button')
      await until("document.body.innerText.includes('Cuota de prueba') && !document.querySelector('dialog[open]')")
      await click('button[aria-label="Editar Cuota de prueba"]')
      await until("document.querySelector('dialog[open] input[min=\"0\"]')?.value === '40000'")
      await type('dialog input[min="0"]','50000')
      await click('dialog form button')
      await until("!document.querySelector('dialog[open]') && document.querySelector('.checklist')?.innerText.includes('50.000')")
    }
    for (const [href,ready,name] of [['/admin/finanzas','#cm-wallet .big-money','cuentas'],['/admin/finanzas?vista=movimientos','.flowbars button','movimientos']]) {
      await click('.fin-tabs a[href="'+href+'"]')
      await until('document.querySelector('+JSON.stringify(ready)+')')
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),name+' overflow '+width)
      await capture(name)
      if(name==='cuentas'){
        assert.match(await evaluate("document.querySelector('#cm-wallet .big-money').textContent"),/35.550.000/)
        assert.match(await evaluate("document.querySelector('#cm-wallet .tally').innerText"),/1.250.000[\s\S]*185.000/)
        assert.equal(await evaluate("document.querySelectorAll('#cm-wallet .entry').length"),4)
        await click('#cm-wallet .entry')
        await until("document.querySelector('.movement-info')?.innerText.includes('36.100.000')")
        assert.match(await evaluate("document.querySelector('.movement-info').innerText"),/35.550.000/)
        await press('Escape')
        await click('#cm-wallet .privacy')
        assert.ok(await evaluate("!document.querySelector('#cm-wallet').innerText.includes('10.550.000')"))
        await click('#cm-wallet .privacy')
        const amount='#cm-wallet-action .wallet-amount input'
        const submit='#cm-wallet-action .primary-button'
        await click('#cm-wallet .edit-total')
        await until("document.querySelector('#cm-wallet-action')")
        await type(amount,'35000000')
        await until("document.querySelector('#cm-wallet-action .neg')?.textContent.includes('550.000')")
        assert.equal(await evaluate("document.querySelector('#cm-wallet-action .wallet-amount input').value"),'35.000.000')
        await capture('ajuste')
        assert.ok(await evaluate("document.querySelector('.ax-admin-modal-body').scrollWidth<=document.querySelector('.ax-admin-modal-body').clientWidth+1"),'Formulario '+width)
        await click(submit)
        await until("window.testWallet?.p_action.kind==='total' && !document.querySelector('#cm-wallet-action') && document.querySelector('#cm-wallet .mini-edit:enabled')")
        assert.deepEqual(await evaluate('window.testWallet.p_action'),{kind:'total',amount:35000000,expectedTotal:35550000,account:'a1',expectedBalance:10550000,reason:''})
        for (const [selector,kind] of [['.mini-edit','adjust'],['.quick button:first-child','in'],['.quick button:nth-child(2)','out'],['.quick button:last-child','move'],['.section-head button','create']]){
          await click('#cm-wallet '+selector)
          await until("document.querySelector('#cm-wallet-action')")
          if(kind==='create')await type('#cm-wallet-action input','Nueva cuenta QA')
          if(kind==='out'||kind==='move'){
            await type(amount,'10550000')
            assert.ok(await evaluate("document.querySelector('#cm-wallet-action .primary-button').disabled"))
          }
          await type(amount,'1000000')
          if(kind==='move')assert.match(await evaluate("document.querySelector('#cm-wallet-action .final').textContent"),/35.550.000/)
          await click(submit)
          await until("window.testWallet?.p_action.kind==="+JSON.stringify(kind)+" && !document.querySelector('#cm-wallet-action') && document.querySelector('#cm-wallet .mini-edit:enabled')")
        }
        await click('.wallet-history summary')
        await click('.balance .switches button:first-child')
        await until("document.querySelector('.curve input')?.max==='6'")
        await click('.balance .plain')
        await until("document.querySelector('.balance .bigvalue')?.textContent.includes('•••') && !document.querySelector('.curve input')")
      }
      if(name==='movimientos'){
        await click('.flowbars button')
        assert.match(await evaluate("document.querySelector('.chartcaption').textContent"),/50.000/)
        await type('input[placeholder="Buscar movimientos"]','sin coincidencia')
        await until("!document.querySelector('.flowbars') && document.querySelector('.cashflow .empty')")
      }
    }
    await open('/admin')
    await until("document.querySelector('.cz-admin .business-goal')")
    await until("document.querySelector('.cz-admin .unit-goal')?.innerText.includes('Faltan 12 unidades')")
    assert.equal(await evaluate("document.querySelectorAll('.cz-business .unit-track .sold').length"),8)
    assert.match(await evaluate("document.querySelector('.cz-business .business-goal strong').innerText"),/6\s*\/\s*10/)
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),'Dashboard overflow ' + width)
    const shot=await send('Page.captureScreenshot',{format:'png'})
    await writeFile(join(profile,'dashboard-' + width + '.png'),Buffer.from(shot.data,'base64'))
    if (width < 700) {
      await click('.cz-table-toggle button')
      await until("document.querySelector('.cz-row-expanded [aria-expanded=true]')")
      await click('.cz-menu-button')
      await until("document.querySelector('.cz-admin-mobile-nav[open]')")
      await click('.cz-admin-mobile-nav a[href="/admin/operacion"]')
    } else {
      await press('k',2)
      await until("document.activeElement?.getAttribute('role') === 'combobox'")
      await type('[role=combobox]','operacion de hoy')
      await press('Enter')
    }
    await until("location.pathname==='/admin/operacion' && document.querySelectorAll('.op-order').length===3")
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),'Operation overflow ' + width)
    await type('.cz-op-filter input','000002')
    await until("document.querySelectorAll('.op-order').length === 1")
    await type('.cz-op-filter input','sin coincidencia')
    await until("document.querySelectorAll('.op-order').length === 0")
  }
  await open('/admin')
  await until("document.querySelector('.cz-dashboard-goals:not(:disabled)')")
  await evaluate("document.querySelector('.cz-dashboard-goals').focus()")
  await click('.cz-dashboard-goals')
  await until("document.querySelector('dialog[open]')?.contains(document.activeElement)")
  await press('Escape')
  await until("document.activeElement === document.querySelector('.cz-dashboard-goals')")
  await click('.cz-admin-search-trigger')
  await type('[role=combobox]','cliente externo')
  await until("document.querySelector('[role=option]')?.innerText.includes('Cliente de prueba')")
  await press('Escape')
  await until("!document.querySelector('.cz-admin-search[open]')")
  await open('/admin/comisiones')
  await until("document.querySelector('.wc-person .wc-pay')?.textContent==='Pagar comisiones'")
  assert.equal(await evaluate("document.querySelector('.wc-person h3').textContent"),'Alba QA')
  assert.match(await evaluate("document.querySelector('.wc-caption').textContent"),/lunes.*domingo/i)
  await click('.wc-person .wc-pay')
  await until("document.querySelector('.wc-transfer')?.textContent.includes('desde el')")
  assert.equal(await evaluate("document.querySelector('.wc-payment-form')!==null"),false)
  await open('/admin/comisiones?semana=2026-11-23')
  await until("document.querySelector('.wc-person .wc-pay')")
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
  assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true)
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.wc-person .wc-pay')).backgroundColor"),'rgb(25, 98, 63)')
  await click('.wc-person .wc-pay')
  await until("document.querySelector('.wc-sales')?.innerText.includes('Parlante QA')")
  assert.match(await evaluate("document.querySelector('.wc-sales').innerText"),/15\.000/)
  assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true)
  await click('.wc-transfer>button')
  await until("document.querySelector('.wc-fields select option[value=a2]')")
  assert.equal(await evaluate("document.querySelector('.wc-payment-form button[type=submit]').disabled"),true)
  await click('.wc-payment-form button.wc-secondary')
  assert.equal(await evaluate("sessionStorage.getItem('qa-week-payment')"),null)
  await click('.wc-transfer>button')
  await until("document.querySelector('.wc-fields select option[value=a2]')")
  await evaluate("const acc=document.querySelector('.wc-fields select');acc.value='a2';acc.dispatchEvent(new Event('change',{bubbles:true}))")
  await click('.wc-payment-form button[type=submit]')
  await until("document.querySelector('.wc-notice')?.innerText.includes('30.000') && document.querySelector('.wc-person h3')?.textContent==='Celia QA'")
  await send('Emulation.setDeviceMetricsOverride',{width:1366,height:860,deviceScaleFactor:1,mobile:false})
  await until("document.querySelector('.desk-disclosure summary')?.textContent.includes('Calendario')")
  await click('.desk-disclosure summary')
  await until("document.querySelector('.desk-filters input[type=date]')?.min")
  const monday = await evaluate("(() => { const day=new Date(document.querySelector('.desk-filters input[type=date]').min+'T12:00Z'); day.setUTCDate(day.getUTCDate()+7+(8-day.getUTCDay())%7); return day.toISOString().slice(0,10) })()")
  await type('.desk-filters input[type=date]',monday)
  await type('.desk-filters input[maxlength]','Decreto QA')
  await click('form.desk-filters button')
  await until("document.body.innerText.includes('Calendario guardado')")
  assert.deepEqual(await evaluate('window.__calendarChange'),{p_monday:monday,p_holiday:true,p_reference:'Decreto QA'})
  await open('/admin/ventas')
  await until("document.querySelectorAll('.sales-workspace tbody tr').length === 3")
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.sales-workspace th'), th => th.innerText)"),
    ['Pedido','Cliente y producto','Entrega','Cobro','Total','Acciones'])
  assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"))
  assert.match(await evaluate("document.querySelector('.sales-workspace .desk-cell small').textContent"), /11:30/)
  await type('.desk-search input', 'drone')
  await until("history.state?.usr?.term==='drone' && document.querySelector('.desk-search input').value==='drone'")
  await evaluate("(() => { const el=document.querySelectorAll('.desk-sales-tools select')[1]; el.value='confirmed'; el.dispatchEvent(new Event('change',{bubbles:true})) })()")
  await until("location.search.includes('estado=confirmed') && document.querySelectorAll('.sales-workspace tbody tr').length === 1")
  await click('.desk-cell a')
  await until("document.querySelector('h1')?.textContent === 'PED-000001'")
  await click('.ax-page-header .ax-actions button')
  await until("document.querySelector('.desk-search input')?.value==='drone' && document.querySelectorAll('.sales-workspace tbody tr').length===1")
  const inquiryId = 'aa000000-0000-0000-0000-000000000001'
  const productId = 'bb000000-0000-0000-0000-000000000002'
  await open('/admin/ventas/nueva')
  await until("document.querySelector('details textarea')")
  await click('details summary')
  const message = ['Nombre: Cliente de prueba','WhatsApp: 0981000000','Ciudad/Zona: Asunción','Consulta web: ' + inquiryId,'Artículos: ' + productId + '/2'].join('\n')
  await evaluate(`(() => {const box=document.querySelector('details textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,${JSON.stringify(message)});box.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await click('details button[type=submit]')
  await until("document.querySelector('.ax-sale-item-line')?.innerText.includes('Producto de prueba')")
  assert.equal(await evaluate("document.querySelector('.ax-sale-item-line input[type=number]').value"), '2')

  await evaluate("sessionStorage.setItem('qa-role','web_sales')")
  await open('/admin/finanzas')
  await until("location.pathname==='/ventas-web' && document.querySelector('.web-heading button')")
  await click('.web-heading button')
  const customer = '.web-order .ax-sale-form > section:nth-of-type(2)'
  const product = '.web-order .ax-add-product-row input'
  const noInvoice=()=>evaluate("(()=>{const sel=document.querySelector('.web-order select:has(option[value=no])');sel.value='no';sel.dispatchEvent(new Event('change',{bubbles:true}))})()")
  const confirmOrder = async () => {
    await noInvoice()
    await click('.web-order .ax-form-footer .primary-button')
    await until("document.querySelector('.web-order dialog[open] .primary-button')")
    assert.ok(await evaluate("!document.querySelector('.web-order dialog').innerText.includes('Ganancia operativa')"))
    await click('.web-order dialog .primary-button')
  }
  await until("document.querySelector('.web-order .ax-fulfillment-tabs')")
  await click('.ax-fulfillment-tabs button:last-child')
  await type(customer+' input','Cliente Retiro QA')
  await type(customer+' input[type=tel]','0981000000')
  await type(product,'Producto')
  await until("document.querySelector('.ax-autocomplete-menu button')")
  await click('.ax-autocomplete-menu button')
  await click('.ax-add-product-row button.primary-button')
  await confirmOrder()
  await until("document.body.innerText.includes('PED-000905') && document.querySelector('.web-desk section a')")
  await evaluate("sessionStorage.setItem('qa-role','cashier')")
  await open('/admin/caja')
  await until("document.querySelector('.pos-scan input')")
  await evaluate("Array.from(document.querySelectorAll('button')).find(el=>el.textContent==='Cobrar pedido').click()")
  await until("document.querySelectorAll('.pq-row').length===3 && !document.querySelector('.pos-payment')")
  assert.equal(await evaluate("document.querySelectorAll('button.pq-row').length"),2)
  await click('.pq-tools button')
  await until("document.querySelectorAll('.pq-row').length===1 && document.querySelector('.pq-row').innerText.includes('Andrea QA')")
  await click('.pq-tools button')
  await type('.pq-tools input','0981000000')
  await until("document.querySelectorAll('.pq-row').length===1 && document.querySelector('.pq-row').innerText.includes('PED-000905')")
  await click('button.pq-row')
  await until("document.querySelector('.pickup-lines li')?.innerText.includes('Producto de prueba') && document.querySelector('.register-exact')")
  assert.ok(await evaluate("document.querySelector('.pickup-lines li').innerText.includes('Código 123') && !!document.querySelector('.pickup-lines img')"))
  await click('.register-exact')
  await click('.pos-payment .bill-check input')
  await click('.pos-payment button.primary-button')
  await until("document.querySelector('.pos-paper')?.textContent.includes('PED-000905')")
  await until("document.querySelector('.bill-dialog[open] .bill-main')")
  await click('.bill-dialog .bill-main')
  await until("document.querySelector('.bill-print .bill-paper')")
  await send('Emulation.setEmulatedMedia',{media:'print'})
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.bill-print')).display==='block' && getComputedStyle(document.querySelector('.pos-paper')).display==='none'"))
  const billPdf=await send('Page.printToPDF',{paperWidth:80/25.4,paperHeight:185/25.4,marginTop:0,marginLeft:0,marginRight:0,marginBottom:0})
  await writeFile(join(profile,'prueba.pdf'),Buffer.from(billPdf.data,'base64'))
  await send('Emulation.setEmulatedMedia',{media:'screen'})
  await press('Escape')
  await until("!document.querySelector('.bill-dialog')")
  await evaluate("window.print=()=>{window.__pickupPrinted=true};Array.from(document.querySelectorAll('button')).find(el=>el.textContent==='Imprimir ticket').click()")
  assert.equal(await evaluate('window.__pickupPrinted'),true)
  await evaluate("sessionStorage.setItem('qa-role','admin')")
  await open('/admin/finanzas?pedido=ret-qa')
  await until("document.querySelector('a[href=\"/admin/ventas/ret-qa\"]')?.textContent==='PED-000905'")
  assert.ok(await evaluate("document.body.innerText.includes('Ventas QA') && document.body.innerText.includes('Caja QA')"))
  await click('.filter-note a')
  await until("document.querySelectorAll('.ledger .ledger-row').length===7")
  for (const role of ['cashier','admin']) {
    await evaluate("sessionStorage.setItem('qa-role'," + JSON.stringify(role) + ")")
    await open('/admin/caja')
    await until("document.querySelector('.pos-terminal .pos-scan input')")
    assert.equal(await evaluate("document.body.innerText.includes('+ Venta rápida')"),role==='admin')
    assert.equal(await evaluate("Boolean(document.querySelector('.cz-admin-sidebar,.admin-sidebar'))"), false)
    await click('.register-switch button:nth-child(3)')
    await type('.register-seller input','Andrea')
    await until("document.querySelector('.rs-match')")
    await click('.rs-match')
    await type('.register-seller > label input','Visita QA')
    await type('.pos-scan input','98765')
    await click('.pos-scan button')
    await until("document.querySelector('.rs-price input')")
    await type('.rs-price input','40000')
    await click('.register-exact')
    assert.ok(await evaluate("document.querySelector('.pos-payment button.primary-button').disabled"))
    await type('.rs-price input','60000')
    await click('.register-exact')
    await click('.pos-payment button.primary-button')
    await until("document.querySelector('.pos-paper')?.textContent.includes('Cliente: RE') && document.querySelector('.pos-paper')?.textContent.includes('908')")
    await open('/admin/caja')
    await until("document.querySelector('.pos-terminal .pos-scan input')")
    await type('.pos-scan input','producto prueba')
    await until("document.querySelector('#pos-products [role=option] img')?.naturalWidth > 0")
    await click('#pos-products [role=option]')
    await until("document.querySelector('.pos-sale tbody tr')?.innerText.includes('Producto de prueba')")
    assert.ok(await evaluate("document.querySelector('.pos-terminal header button[title]')?.disabled"))
    await type('.pos-scan input','123')
    await click('.pos-scan button')
    await until("document.querySelector('.register-photo img')?.naturalWidth > 0")
    await press('F4')
    await until("document.activeElement.matches('.pos-payment input[inputmode=numeric]')")
    await type('.pos-payment input[inputmode=numeric]', '10000000')
    assert.equal(await evaluate("document.activeElement.value"), '10.000.000')
    const registerShot = await send('Page.captureScreenshot',{format:'png'})
    await writeFile(join(profile,'caja-' + role + '.png'), Buffer.from(registerShot.data,'base64'))
    await evaluate("(() => {const el=document.querySelector('.pos-payment select');el.value='transfer';el.dispatchEvent(new Event('change',{bubbles:true}))})()")
    await until("document.querySelector('.pos-bank-check')")
    assert.equal(await evaluate("document.querySelector('.pos-transfer-fields input[maxlength=\"180\"]').labels[0].textContent"),'Nombre del cliente o titular de la cuenta')
    assert.equal(await evaluate("document.querySelectorAll('.pos-transfer-fields input:not([type=checkbox])').length"),1)
    await type('.pos-transfer-fields input[maxlength="180"]','Titular QA')
    await until("document.querySelector('.pos-payment button.primary-button').disabled")
    await click('.pos-bank-check input')
    await type('.pos-sale tbody input[type=number]','3')
    await until("document.querySelector('.pos-payment button.primary-button').disabled && !document.querySelector('.pos-bank-check input').checked")
    await click('.pos-bank-check input')
    await click('.pos-payment button.primary-button')
    await until("document.querySelector('.pos-paper .transfer-sign') && document.querySelector('.pos-paper').textContent.includes('Titular QA')")
    assert.equal(await evaluate("document.querySelector('.pos-paper .transfer-slip').textContent.includes('Referencia')"),false)
    await send('Emulation.setEmulatedMedia',{media:'print'})
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.pos-paper')).display !== 'none' && getComputedStyle(document.querySelector('#root')).display === 'none'"),true)
    await send('Emulation.setEmulatedMedia',{media:'screen'})
    if (role === 'cashier') {
      await until("!document.querySelector('.pos-terminal header button[title]').disabled")
      await click('.pos-terminal header button[title]')
      const openOrder = "location.pathname==='/ventas-web' && document.querySelector('.web-order .ax-autocomplete input')"
      await until(openOrder)
      assert.equal(await evaluate("Boolean(document.querySelector('.cz-admin-sidebar,.web-desk a[href=\"/admin\"]'))"),false)
      assert.ok(await evaluate("document.querySelector('.ax-fulfillment-tabs .active').textContent==='Delivery'"))
      await click('.web-order .ax-panel summary')
      await evaluate(`(() => {const box=document.querySelector('.web-order .ax-panel textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,${JSON.stringify(message)});box.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      await click('.ax-panel button[type=submit]')
      await until("document.querySelector('.ax-sale-item-line')?.innerText.includes('Producto de prueba')")
      await click('.ax-fulfillment-tabs button:nth-child(2)')
      await type(customer+' .form-grid label:nth-child(4) input','12345')
      await type(customer+' .form-grid label:nth-child(5) input','Envíos QA')
      await type(customer+' input[inputmode=numeric]','15000')
      await evaluate("(() => { const el=document.querySelector('.web-order .ax-sale-form > section:last-of-type select'); el.value='transfer'; el.dispatchEvent(new Event('change',{bubbles:true})) })()")
      await type('.web-order .ax-sale-form > section:last-of-type input[maxlength="120"]','Titular de prueba')
      await confirmOrder()
      await until("document.querySelector('.web-confirmation')?.innerText.includes('Encomienda')")
      assert.ok(await evaluate("!document.querySelector('.web-confirmation a.primary-button')"))
      const shipping=await evaluate("JSON.parse(sessionStorage.getItem('qa-delivery'))")
      assert.equal(shipping.customer_document,'12345')
      assert.equal(shipping.shipping_carrier_name,'Envíos QA')
      assert.equal(shipping.web_request_id,inquiryId)
      assert.equal(shipping.financial_account_id,'b1')
      assert.equal(shipping.delivery_charged,15000)
      await click('.web-heading button')
      await until(openOrder)
      const chooseSeller=async()=>{
        await type('.web-order .ax-autocomplete input','REV-0099')
        await until("document.querySelector('.ax-autocomplete-menu button')?.innerText.includes('Andrea QA')")
        await click('.ax-autocomplete-menu button')
      }
      const addToy=async()=>{
        await type(product,'Auto')
        await until("document.querySelector('.ax-autocomplete-menu button')?.innerText.includes('45.000')")
        await click('.ax-autocomplete-menu button')
        await click('.ax-add-product-row button.primary-button')
      }
      await chooseSeller()
      await type(customer+' input','Delivery QA')
      await type(customer+' input[type=tel]','0981000000')
      await evaluate("(()=>{const sel=document.querySelector('.web-order select:has(option[value=Luque])');sel.value='Luque';sel.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await type(customer+' .cz-dispatch input[maxlength="100"]','Barrio de prueba')
      await type(customer+' input[type=url]','https://www.google.com/maps?q=-25.26,-57.49')
      await type(customer+' input[aria-label="Referencia 1"]','Frente al parque')
      await type(customer+' input[inputmode=numeric]','10000')
      await addToy()
      await click(customer+' .cz-dispatch .lg-row button:nth-child(2)')
      await click('.web-order .desk-disclosure summary')
      await evaluate("(() => {const el=document.querySelector('.web-order .desk-disclosure textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Portón azul');el.dispatchEvent(new Event('input',{bubbles:true}))})()")
      await click('.web-order .checkbox-label input')
      await type('.web-order .ax-sale-form > section:last-of-type input[inputmode=numeric]','100000')
      await confirmOrder()
      await until("document.querySelector('.web-confirmation')?.innerText.includes('Delivery QA')")
      const delivery=await evaluate("JSON.parse(sessionStorage.getItem('qa-delivery'))")
      assert.equal(delivery.admin_notes,'Portón azul')
      assert.equal(delivery.delivery_city,'Luque')
      assert.equal(delivery.cash_tendered_amount,100000)
      assert.equal(delivery.delivery_charged,10000)
      await click('.web-heading button')
      await until(openOrder)
      await chooseSeller()
      await click('.ax-fulfillment-tabs button:last-child')
      await type(customer+' input','Retiro QA')
      await type(customer+' input[type=tel]','0981000000')
      await addToy()
      await evaluate("document.querySelector('.web-order .ax-add-product-row input').focus()")
      await type(product,'01234567')
      await press('Enter')
      await until("document.querySelector('.ax-sale-item-line input[type=number]')?.value==='2'")
      await type('.ax-sale-item-line input[inputmode=numeric]','40000')
      await noInvoice()
      await click('.ax-form-footer .primary-button')
      await until("document.querySelector('.web-order [role=alert]')?.innerText.includes('menor a la base')")
      await type('.ax-sale-item-line input[inputmode=numeric]','60000')
      await until("document.querySelector('.ax-mini-total')?.innerText.includes('120.000') && document.querySelector('.ax-sale-item-line')?.innerText.includes('30.000')")
      await evaluate('window.scrollTo(0,0)')
      for (const width of [320,390,1366]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<700})
        assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Venta de revendedor a '+width)
        const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
        await writeFile(join(profile,'reventa-'+width+'.png'),Buffer.from(shot.data,'base64'))
      }
      await confirmOrder()
      await until("document.querySelector('.web-desk > section .primary-button')?.innerText.includes('Recuperar')")
      const order=await evaluate("JSON.parse(sessionStorage.getItem('qa-resale'))")
      assert.equal(order.p_payload.reseller_id,'rev-qa')
      assert.deepEqual(order.p_payload.items,[{product_id:'toy',unit_sale_price:60000,quantity:2,base:45000}])
      await open('/ventas-web')
      await until("document.querySelector('.web-desk > section')?.innerText.includes('Andrea QA') && !document.querySelector('.ax-sale-form')")
      await click('.web-desk > section .primary-button')
      await until("document.querySelector('.web-confirmation')?.innerText.includes('PED-000906') && document.querySelector('.web-table summary')")
      assert.equal(await evaluate("document.querySelector('.web-confirmation a.primary-button').getAttribute('href')"),'/admin/caja?pedido=906')
      await click('.web-confirmation a.primary-button')
      await until("document.querySelector('.pickup-lines')?.innerText.includes('Auto a control') && document.querySelector('.register-exact')")
      await evaluate("sessionStorage.setItem('qa-closed','yes');localStorage.removeItem('camaraza.pos.turn-qa')")
      await open('/admin/caja?pedido=906')
      await until("document.querySelector('.cashier-workspace form') && document.body.innerText.includes('#906')")
      assert.ok(await evaluate("document.querySelector('.cashier-workspace header').innerText.includes('Ventas web') && !document.querySelector('.pos-payment')"))
      await type('.cashier-workspace form input[inputmode=numeric]','300000')
      await click('.cashier-workspace form .primary-button')
      await until("document.querySelector('.pickup-lines')?.innerText.includes('Auto a control') && document.querySelector('.register-exact')")
      await click('.register-exact')
      await click('.pos-payment button.primary-button')
      await until("document.querySelector('.pos-paper')?.textContent.includes('Cliente: RE')")
      assert.ok(await evaluate("!location.search.includes('pedido=') && !document.querySelector('.pos-paper').textContent.includes('Andrea QA')"))
      console.log('Cajero, revendedor, base, comisión, recuperación y cobro único con ticket RE verificados.')
      await open('/admin/productos')
      await until("location.pathname === '/login'")
      await evaluate("localStorage.removeItem('camaraza.pos.turn-qa')")
    }
  }
  await evaluate("sessionStorage.setItem('qa-role','reseller')")
  await open('/')
  await until("document.querySelector('a[href=\"/panel/cuenta\"]')")
  assert.equal(await evaluate("!!document.querySelector('a[href=\"/admin/facturacion\"]')"),false)
  await click('a[href="/panel/cuenta"]')
  await until("document.querySelector('a[href=\"/precio-mayorista\"]')")
  assert.ok(await evaluate("document.querySelector('a[href=\"/precio-mayorista\"]').textContent.includes('Precio mayorista')"))
  await click('a[href="/precio-mayorista"]')
  await until("document.querySelector('.trade-minimum')?.innerText.includes('1.000.000 Gs') && document.querySelector('.tr-info')?.innerText.includes('45.000')")
  assert.deepEqual(errors, [], 'Excepciones sin controlar')
  console.log('Retiro por celular, ticket, movimiento y navegación de Ventas verificados.')
  console.log('Caja para cajero y administrador, acceso restringido, foto, efectivo y consulta web verificados.');
  console.log('Admin: dashboard, datos, teclado, menú móvil y filtro verificados a 320/390/768/1366 px. Capturas: '+profile)
  }
} finally {
  ws?.close()
  browser.kill()
  await server.close()
}
