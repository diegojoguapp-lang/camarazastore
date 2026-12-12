import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { findProducts, rank, giftMatch } from '../src/lib/catalogSearch.js'
import { prepareRequest, rememberRequest } from '../src/storefront/tracking.js'
import { readWebInquiry, webInquiryFooter } from '../src/lib/webInquiry.js'

const mini = {id:'7ca04cb2-cf05-4e0e-a375-7bdfedd49aed', name:'Mini dron con cámara', model:'A-1205', retail_price:120000, quantity:2}
const auto = {name:'Auto a control remoto', admin_details:{sku:'ABC-1234'}, barcode:'077000091880'}
test('Catálogo · acentos, sinónimos, transposición y búsqueda por identificador',()=>{
  assert.deepEqual(findProducts([mini,auto],'camara dron'),[mini])
  assert.deepEqual(findProducts([mini,auto],'coche control'),[auto])
  assert.deepEqual(findProducts([mini,auto],'camraa'),[mini])
  assert.deepEqual(findProducts([mini,auto],'abc1234'),[auto])
  assert.deepEqual(findProducts([mini,auto],'077000091880'),[auto])
  assert.equal(rank('ABC1235','ABC1234'),0)
  assert.equal(rank('077000091881',auto.barcode),0)
  assert.equal(giftMatch(auto,'peques'),true)
})
test('La búsqueda conserva el orden de precio seleccionado',()=>{
  const camara={name:'Cámara'}
  assert.deepEqual(findProducts([mini,camara],'camara'),[camara,mini])
  assert.deepEqual(findProducts([mini,camara],'camara','price_asc'),[mini,camara])
})
test('La consulta se puede importar sin compartir la clave privada de seguimiento',async t=>{
  const data=new Map()
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}})
  t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original)
    else delete globalThis.localStorage})
  const customer={name:'Prueba',fulfillment:'pickup'}
  const first=await prepareRequest([mini],customer)
  rememberRequest(first)
  const footer=webInquiryFooter([mini],first.reference).join('\n')
  assert.equal(footer.includes(first.key),false)
  assert.equal(first.reference.replaceAll('-',''),createHash('sha256').update(first.key).digest('hex').slice(0,32))
  assert.deepEqual(readWebInquiry(footer),{reference:first.reference,lines:[[mini.id,2]]})
  assert.equal((await prepareRequest([mini],customer)).reference,first.reference)
  assert.notEqual((await prepareRequest([{...mini,quantity:3}],customer)).reference,first.reference)
  assert.notEqual((await prepareRequest([mini],{...customer,fulfillment:'shipping'})).reference,first.reference)
})
