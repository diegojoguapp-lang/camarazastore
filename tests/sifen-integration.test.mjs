import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { spawnSync } from 'node:child_process'
import { dv, validRuc, pyTime, vatDetails, profileIssues, saleIssues } from '../src/lib/sifen.js'
import { buildTestInvoice, controlCode, namespace, testLabel } from '../src/lib/sifenXml.js'
import { sifenExample } from '../src/lib/sifenExample.js'
import { credentials, checkIssuer, signTestInvoice, testQr, verifySigned } from '../scripts/sifen/firma.mjs'
import { envelope, outcome } from '../scripts/sifen/soap.mjs'
import { testReceipt } from '../scripts/sifen/kude.mjs'
import { mockPfx } from './fixtures/sifen-cert.mjs'

const cdc='01444444017001001001452822017012515873260988'
const sequence={serial:1,security:98123,now:new Date('2026-12-17T01:02:03Z')}
const build=({doc,profile,options})=>buildTestInvoice(doc,profile,options,sequence)

test('el certificado de la unipersonal debe identificar el RUC exacto del emisor',()=>{
  const {publicCert}=credentials(mockPfx('local',false,'44444401-7'),'local')
  assert.match(checkIssuer(publicCert,'44444401-7').status,/locales/)
  assert.throws(()=>checkIssuer(publicCert,'1234567-9'),/RUC/)
})

test('CDC de la DNIT, dígito de control, fecha de Paraguay y secuencia fiscal independiente',()=>{
  assert.equal(dv(cdc.slice(0,-1)),cdc.at(-1))
  assert.equal(controlCode({document:'44444401-7',branch:'001',point:'001'},14528,'2017-01-25',587326098),'0144444401700100100145281201701251587326098'+dv('0144444401700100100145281201701251587326098'))
  assert.equal(pyTime(sequence.now),'2026-12-16T22:02:03')
  const {doc,profile,options}=sifenExample()
  const entry=buildTestInvoice({...doc,number:123456},profile,options,sequence)
  assert.equal(entry.cdc.length,44)
  assert.equal(entry.cdc.substring(17,24),'0000001')
  assert.equal(entry.cdc.substring(25,33),'20261216')
  assert.equal(validRuc('1234567-9'),true)
  for(const value of ['1234567-8','1234-5','',null,'0000000-0']) assert.equal(validRuc(value),false)
  for(const fields of [{serial:0},{serial:1e7},{security:0},{security:1},{security:1e9}])
    assert.throws(()=>buildTestInvoice(doc,profile,options,{...sequence,...fields}))
})

test('QR coincide con la huella publicada en el ejemplo del MT 150 y no expone el CSC',()=>{
  const qr=testQr({cdc,stamp:'2017-01-25T09:35:17',receiver:'dRucRec=88899990',total:300000,tax:{total:27272},count:2},'yzGYhUx1/XYYzksWB+fPR3Qc50c=')
  assert.ok(qr.endsWith('&cHashQR=97ddbb3c1e7d65af03a70ffe21f2b34846ab1c89e0566c35222086766b7374ed'))
  assert.ok(!qr.includes('ABCD0000')&&qr.includes('/consultas-test/'))
})

test('IVA ya incluido por línea, sin usar coma flotante ni subir el precio',()=>{
  const {doc}=sifenExample()
  const tax=vatDetails(doc.items)
  assert.deepEqual([tax.total,tax.five,tax.ten,tax.base,tax.gross[0]],['15000','5000','10000','200000',5000])
  assert.deepEqual(vatDetails([{amount:1,rate:10}]).lines[0],{base:'0.90909091',vat:'0.09090909'})
  assert.equal(vatDetails([{amount:1,rate:5},{amount:1,rate:5}]).total,'0.0952381')
  assert.equal(vatDetails([{amount:70000,rate:0}]).total,'0')
})

test('XML para CI o RUC, efectivo, mixto, envío, venta electrónica, escapado y leyenda TEST',()=>{
  const a=sifenExample(), basic=build(a)
  assert.ok(basic.xml.includes('<dNumIDRec>1234567</dNumIDRec>'))
  assert.equal(basic.xml.split(testLabel).length,3)
  assert.doesNotMatch(basic.xml,/dRucRec|Signature|dCarQR|[\r\n]/)
  a.doc.buyer={type:'ruc',document:'1234567-9',name:'Luz & <empresa>'}
  a.doc.items[2].item='delivery'
  a.doc.method='mixed'
  a.doc.transfer=10000
  a.options={presence:2,taxpayer:2}
  const {xml}=build(a)
  assert.match(xml,/<dNomRec>Luz &amp; &lt;empresa&gt;<\/dNomRec>/)
  assert.match(xml,/<iTipTra>3<.*<iTiContRec>2<.*<iIndPres>2</)
  assert.match(xml,/<dMonTiPag>210000<.*<iTiPago>5<.*<dMonTiPag>10000</)
  assert.ok(!xml.includes('dNumIDRec'))
  a.doc.method='transfer'
  a.doc.transfer=a.doc.total
  assert.match(build(a).xml,/<iTiPago>5<.*<dMonTiPag>220000</)
})

test('no se generan documentos incompletos, devueltos, con tasa desconocida o de reventa sin confirmar',()=>{
  const a=sifenExample()
  for(const patch of [{saleStatus:'returned'},{adjustment:'void'},{total:1},{items:[]},{method:'card'},
    {method:'mixed'},{method:'mixed',transfer:a.doc.total},{channel:'Reventa'},{buyer:{type:'ruc',document:'1234567-9',name:'Nombre'}}])
    assert.throws(()=>build({...a,doc:{...a.doc,...patch}}))
  assert.equal(saleIssues({...a.doc,channel:'Reventa'},{presence:1,confirmBuyer:true}).length,0)
  for (const patch of [{rate:null},{rate:12},{price:0},{qty:2},{amount:123},{name:'\u0000'}]) {
    const bad=sifenExample()
    Object.assign(bad.doc.items[0],patch)
    assert.throws(()=>build(bad))
  }
  assert.equal(profileIssues({...a.profile,start:''},true).length,0)
  for (const start of ['','2025-02-29','2099-12-01']) assert.throws(()=>build({...a,profile:{...a.profile,start}}))
})

test('certificado temporal, validación independiente, XMLDSig y reimpresión sin depender de un servicio de QR',()=>{
  const pfx=mockPfx('test')
  assert.throws(()=>credentials(pfx,'wrong'))
  assert.throws(()=>credentials(mockPfx('test',true),'test'))
  const keys=credentials(pfx,'test')
  assert.throws(()=>checkIssuer(keys.publicCert,'44444401-7'),/firma/)
  const sample=sifenExample()
  sample.doc.buyer.name='A & B <Cámara>'
  const invoice=build(sample)
  const {xml,qr}=signTestInvoice(invoice,keys)
  assert.ok(xml.includes('<Reference URI="#'+invoice.cdc+'">')&&xml.includes('<gCamFuFD>'))
  assert.doesNotMatch(xml,/PRIVATE KEY|ABCD00000/)
  assert.throws(()=>verifySigned(invoice,xml.replace('220000','220001'),keys.publicCert))
  assert.throws(()=>verifySigned(invoice,xml.replace('cHashQR=','cHashQR=0'),keys.publicCert))
  const html=testReceipt({xml,qr})
  assert.match(html,/SIN VALOR FISCAL/)
  assert.match(html,/<svg/)
  assert.ok(html.includes('A &amp; B &lt;Cámara&gt;')&&!html.includes('<script'))
  if(process.env.SIFEN_TEST_XSD) {
    const result=spawnSync(process.env.SIFEN_TEST_PYTHON||'python',['scripts/sifen/validar.py',process.env.SIFEN_TEST_XSD],{input:xml})
    assert.equal(result.status,0,result.stderr?.toString())
  }
})

const soap=body=>'<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope" xmlns="'+namespace+'"><env:Body>'+body+'</env:Body></env:Envelope>'
const queued=soap('<rResEnviLoteDe><dCodRes>0300</dCodRes><dProtConsLote>123456789012345</dProtConsLote></rResEnviLoteDe>')
const processing=soap('<rResEnviConsLoteDe><dCodResLot>0361</dCodResLot></rResEnviConsLoteDe>')
const response=(state='Aprobado')=>soap('<rResEnviConsLoteDe><dCodResLot>0362</dCodResLot><gResProcLote><id>'+cdc+
  '</id><dEstRes>'+state+'</dEstRes><dProtAut>9999999999</dProtAut><gResProc><dCodRes>0260</dCodRes></gResProc></gResProcLote></rResEnviConsLoteDe>')

test('lote ZIP recuperable, solicitudes SOAP y control de resultados por CDC',()=>{
  const body=envelope('submit',1,'<rDE/>')
  const data=unzipSync(Buffer.from(body.match(/<xDE>(.+)<\/xDE>/)[1],'base64'))
  assert.equal(strFromU8(data['lote.xml']),'<rLoteDE xmlns="'+namespace+'"><rDE/></rLoteDE>')
  assert.throws(()=>envelope('poll',1,'</x>'))
  assert.throws(()=>envelope('lookup','0',cdc))
  assert.equal(outcome('submit',queued).status,'pending')
  const longBatch=outcome('submit',queued.replace('123456789012345','11158097383597290')).batch
  assert.match(envelope('poll','2',longBatch),/<dProtConsLote>11158097383597290<\/dProtConsLote>/)
  assert.throws(()=>envelope('poll','2',Number(longBatch)))
  assert.throws(()=>outcome('submit',queued.replace('123456789012345','1'.repeat(21))))
  assert.equal(outcome('poll',processing,cdc).status,'pending')
  assert.equal(outcome('poll',response(),cdc).status,'approved')
  assert.equal(outcome('poll',response('Aprobado con observación'),cdc).status,'observed')
  assert.equal(outcome('poll',response('Rechazado'),cdc).status,'rejected')
  for(const xml of [soap('<Fault/>'),response().replace(cdc,cdc.slice(1)),'<!DOCTYPE x>'+response(),response().replace('0260','1234</dCodRes><dCodRes>0260'),processing.replace(namespace,'urn:test')])
    assert.throws(()=>outcome('poll',xml,cdc))
})

test('cola TEST conserva una sola numeración y permite consultar tras una respuesta perdida, sin reenvío',async()=>{
  const {openJournal,prepare,processTest}=await import('../scripts/sifen/registro.mjs')
  const db=openJournal(':memory:')
  try {
    const buildJob=()=>({cdc,xml:'<rDE/>',qr:'example'})
    const job=prepare(db,'scope','uno',1,buildJob)
    assert.equal(prepare(db,'scope','uno',100,()=>assert.fail()).id,job.id)
    let sends=0
    const dropped=async()=>{sends++;throw Error('timeout')}
    assert.equal((await processTest(db,job.id,'submit',dropped,100)).status,'check')
    await assert.rejects(processTest(db,job.id,'submit',dropped,600101))
    await assert.rejects(processTest(db,job.id,'lookup',dropped,150))
    assert.equal(sends,1)
    const lookup=soap('<rResEnviConsDe><dCodRes>0422</dCodRes><xContenDE><rContDe><rDE><DE Id="'+cdc+'"/></rDE><dProtAut>9876543210</dProtAut></rContDe></xContenDE></rResEnviConsDe>')
    assert.equal((await processTest(db,job.id,'lookup',async()=>lookup,600110)).status,'found')
    await assert.rejects(processTest(db,job.id,'submit',dropped,2000000))
    const again=prepare(db,'scope','dos',1,({serial})=>({...buildJob(),cdc:'9'+cdc.slice(1),xml:String(serial)}))
    assert.equal(again.serial,2)
    const a=processTest(db,again.id,'submit',async()=>queued,20)
    await assert.rejects(processTest(db,again.id,'submit',dropped,21))
    assert.equal((await a).status,'pending')
    assert.equal((await processTest(db,again.id,'poll',async()=>response().replace(cdc,again.cdc),600030)).status,'approved')
    assert.equal(sends,1)
  } finally {db.close()}
})
