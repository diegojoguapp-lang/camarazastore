import { Buffer } from 'node:buffer'
import { request } from 'node:https'
import { setTimeout, clearTimeout } from 'node:timers'
import { DOMParser } from '@xmldom/xmldom'
import { strToU8, zipSync } from 'fflate'
import { namespace } from '../../src/lib/sifenXml.js'

const soap='http://www.w3.org/2003/05/soap-envelope'
// DNIT's service examples use 17 digits for the batch. Keep it opaque, never a JS number.
const protocol=/^\d{1,20}$/
const services={
  submit:['async/recibe-lote','rEnvioLote','rResEnviLoteDe'],
  poll:['consultas/consulta-lote','rEnviConsLoteDe','rResEnviConsLoteDe'],
  lookup:['consultas/consulta','rEnviConsDe','rResEnviConsDe']
}

export function envelope(action,id,value) {
  if(!Object.hasOwn(services,action)||!/^[1-9]\d{0,14}$/.test(id)) throw Error('Operación de prueba inválida.')
  const [,tag]=services[action]
  let field
  if(action==='submit') {
    const batch='<rLoteDE xmlns="'+namespace+'">'+value+'</rLoteDE>'
    const zip=zipSync({'lote.xml':strToU8(batch)})
    field='<xDE>'+Buffer.from(zip).toString('base64')+'</xDE>'
  } else if(action==='poll'&&typeof value==='string'&&protocol.test(value)) field='<dProtConsLote>'+value+'</dProtConsLote>'
  else if(action==='lookup'&&/^\d{44}$/.test(value)) field='<dCDC>'+value+'</dCDC>'
  else throw Error('Revisá la referencia de consulta.')
  return '<env:Envelope xmlns:env="'+soap+'"><env:Header/><env:Body><'+tag+' xmlns="'+namespace+
    '"><dId>'+id+'</dId>'+field+'</'+tag+'></env:Body></env:Envelope>'
}

function invalid() {throw Error('Respuesta de SIFEN ambigua o incompleta. Consultá el estado antes de reenviar.')}
const children=node=>Array.from(node.childNodes).filter(n=>n.nodeType===1)
function child(node,tag,ns=namespace) {
  const found=children(node).filter(n=>n.localName===tag&&n.namespaceURI===ns)
  return found.length===1?found[0]:invalid()
}
function field(node,tag,pattern) {
  const element=child(node,tag)
  const value=element.textContent.trim()
  return !children(element).length && pattern.test(value)?value:invalid()
}
const codePattern=/^\d{4}$/

// Only matching, final per-document results can mark a submitted test as accepted.
export function outcome(action,raw,cdc) {
  if(!Object.hasOwn(services,action)||typeof raw!=='string'||raw.length>2097152||/<!/i.test(raw)) invalid()
  const root=new DOMParser({onError:invalid}).parseFromString(raw,'application/xml').documentElement
  if(root.localName!=='Envelope'||root.namespaceURI!==soap) invalid()
  const body=child(root,'Body',soap)
  if(children(body).length!==1) invalid()
  const response=child(body,services[action][2])
  const code=field(response,action==='poll'?'dCodResLot':'dCodRes',codePattern)
  if(action==='submit') {
    if(code==='0300') return {status:'pending',code,batch:field(response,'dProtConsLote',protocol)}
    return {status:code==='0301'?'notQueued':'check',code}
  }
  if(!/^\d{44}$/.test(cdc)) invalid()
  if(action==='lookup') {
    if(code!=='0422') return {status:'check',code}
    const wrapper=child(response,'xContenDE')
    const container=child(wrapper,'rContDe')
    if(child(child(container,'rDE'),'DE').getAttribute('Id')!==cdc) invalid()
    return {status:'found',code,protocol:field(container,'dProtAut',protocol)}
  }
  if(code!=='0362') return {status:code==='0361'?'pending':'check',code}
  const entry=child(response,'gResProcLote')
  if(field(entry,'id',/^\d{44}$/)!==cdc) invalid()
  const label=field(entry,'dEstRes',/^.{1,40}$/u)
  const codes=children(entry).filter(n=>n.localName==='gResProc'&&n.namespaceURI===namespace)
    .map(n=>field(n,'dCodRes',codePattern))
  if(!codes.length) invalid()
  if(label==='Rechazado') return {status:'rejected',code,codes}
  if(!/^Aprobado( con (observación|observaciones))?$/iu.test(label)) invalid()
  return {status:label==='Aprobado'?'approved':'observed',code,codes,protocol:field(entry,'dProtAut',protocol)}
}

// Fixed test services only. Node does not follow redirects. No XML, names or credentials in logs.
export function sendTest(action,body,tls) {
  if(!Object.hasOwn(services,action)||!tls.pfx||!tls.passphrase) throw Error('Falta la configuración del ambiente de prueba.')
  const url='https://sifen-test.set.gov.py/de/ws/'+services[action][0]+'.wsdl'
  return new Promise((resolve,reject)=>{
    const req=request(url,{agent:false,method:'POST',rejectUnauthorized:true,minVersion:'TLSv1.2',
      pfx:tls.pfx,passphrase:tls.passphrase,
      headers:{'Content-Type':'application/soap+xml; charset=utf-8','Content-Length':Buffer.byteLength(body)}
    },res=>{
      if(res.statusCode!==200) {res.resume();reject(Error());return}
      const chunks=[]
      let size=0
      res.on('data',buf=>{
        size+=buf.length
        if(size>2097152) res.destroy(Error())
        else chunks.push(buf)
      })
      res.on('error',reject)
      res.on('aborted',()=>reject(Error()))
      res.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')))
    })
    const timer=setTimeout(()=>req.destroy(Error()),20000)
    req.on('close',()=>clearTimeout(timer))
    req.on('error',reject)
    req.end(body)
  }).catch(()=>{throw Error('No se pudo confirmar la respuesta de SIFEN TEST.')})
}
