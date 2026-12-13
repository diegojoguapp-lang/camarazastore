import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reconcile,recommendations,phone,shopSlug,answer,clientPrice} from '../src/lib/sellerTools.js'

const gift={name:'Linterna',wholesale_price:90000,suggested_price:140000,own:130000,gift:true,prior:1,recent:5,available_stock_quantity:3,track_inventory:true}
const other={name:'Dron',wholesale_price:50000,suggested_price:100000,gift:false,prior:30,recent:4,available_stock_quantity:90,track_inventory:false}

test('el precio al cliente es personal, sin exponer la base',()=>{
  const result=answer('Un regalo hasta 130 mil',[gift,other],String)
  assert.match(result.message,/Linterna · 130000/)
  assert.doesNotMatch(result.message,/90000|140000|Dron/)
  assert.equal(clientPrice({...gift,own:1000}),140000)
  assert.equal(answer('¿Cuál es la garantía del dron?',[gift,other],String).items[0].name,'Dron')
  assert.match(answer('Me dijeron que es caro',[gift],String).message,/gastar/)
})
test('tendencia, stock conocido y regalos respetan la selección',()=>{
  const products=[gift,other]
  for(const category of ['stock','trend','gift'])assert.deepEqual(recommendations(products,category),[gift])
  assert.equal(recommendations(products,'gift',120000).length,0)
  assert.equal(recommendations([{...gift,recent:2}],'trend').length,0)
})
test('el carrito requiere revisar aumentos, faltantes y cantidades',()=>{
  const cart=[{id:'a',price:130000,qty:2}]
  const products=[{id:'a',price:130000,available:2}]
  assert.equal(reconcile(cart,products).total,260000)
  assert.equal(reconcile(cart,products).changed,false)
  assert.equal(reconcile(cart,[]).changed,true)
  const result=reconcile(cart,[{id:'a',price:135000,available:1}])
  assert.equal(result.changed,true)
  assert.equal(result.total,135000)
})
test('nombres y WhatsApp en formato paraguayo',()=>{
  assert.equal(shopSlug('María Regalos!'),'maria-regalos')
  assert.equal(phone('0981 123 456'),'595981123456')
  assert.equal(phone('+595 981 123 456'),'595981123456')
})
