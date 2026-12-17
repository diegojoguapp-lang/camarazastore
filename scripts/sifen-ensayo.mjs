// Private CLI. No web endpoint. TEST can only submit a fixed basket, never an order from Camaraza.
import process from 'node:process'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, isAbsolute, relative } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { sifenExample } from '../src/lib/sifenExample.js'
import { buildTestInvoice } from '../src/lib/sifenXml.js'
import { credentials, checkIssuer, signTestInvoice } from './sifen/firma.mjs'
import { testReceipt } from './sifen/kude.mjs'
import { openJournal, prepare, processTest } from './sifen/registro.mjs'
import { sendTest } from './sifen/soap.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
function outside(path) {
  if(!path||!isAbsolute(path)) throw Error('Usá rutas absolutas para los archivos privados.')
  const target=realpathSync(path)
  const rel=relative(root,target)
  if(!isAbsolute(rel)&&!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))) throw Error('Guardá las pruebas fuera del proyecto.')
  return target
}

function validate(xml,env) {
  const validator=fileURLToPath(new URL('./sifen/validar.py',import.meta.url))
  const check=spawnSync(env.SIFEN_TEST_PYTHON||'python',[validator,outside(env.SIFEN_TEST_XSD)],{
    input:xml,timeout:15000,windowsHide:true,env:{PATH:env.PATH,SystemRoot:env.SystemRoot}
  })
  if(check.status!==0) throw Error('Falló el control externo de XSD y firma. Verificá los esquemas locales y Python.')
}

async function main([action,ref],env) {
  if(!['inspect','prepare','submit','poll','lookup','receipt','status'].includes(action)||(action!=='inspect'&&!/^[\w-]{1,60}$/.test(ref||''))) {
    throw Error('Elegí inspect o bien prepare, submit, status, poll, lookup o receipt con una referencia corta.')
  }
  const dir=outside(env.SIFEN_TEST_DIR)
  const config=JSON.parse(readFileSync(join(dir,'perfil.json'),'utf8'))
  if(config.environment!=='TEST') throw Error('Solo se admite un perfil TEST.')
  const {issuer,profile,buyer,options}=config
  const scope=[issuer.document,issuer.branch,issuer.point].join('/')
  const db=openJournal(join(dir,'sifen-test.sqlite'))
  let pfx
  try {
    const job=ref&&db.prepare('SELECT * FROM jobs WHERE scope=? AND ref=?').get(scope,ref)
    if(action==='status') {
      if(!job) throw Error('Referencia inexistente.')
      return {status:job.state,attempts:db.prepare('SELECT operation,started,result FROM attempts WHERE job=? ORDER BY id').all(job.id)}
    }
    if(action==='receipt') {
      if(!job) throw Error('Primero prepará la prueba.')
      writeFileSync(join(dir,job.cdc+'.html'),testReceipt(job),{mode:0o600})
      return {status:'Vista de impresión en la carpeta privada.'}
    }
    if(!job&&!['inspect','prepare'].includes(action)) throw Error('Primero prepará la prueba.')
    if(action==='prepare'&&job) return {status:job.state,existing:true}
    if(['submit','poll','lookup'].includes(action)&&env.SIFEN_TEST_NETWORK!=='SOLO_TEST') throw Error('Red de prueba desactivada.')
    pfx=readFileSync(outside(env.SIFEN_TEST_PFX))
    const passphrase=env.SIFEN_TEST_PASSWORD
    const keys=credentials(pfx,passphrase)
    const cert=new X509Certificate(keys.publicCert)
    const inspection=checkIssuer(keys.publicCert,issuer.document)
    if(action==='inspect') return inspection
    if(action==='prepare') {
      const doc={...sifenExample().doc,issuer,buyer}
      const ready=prepare(db,scope,ref,config.firstSerial,sequence=>{
        const invoice=buildTestInvoice(doc,profile,options,sequence)
        const signed=signTestInvoice(invoice,keys)
        validate(signed.xml,env)
        return {...signed,cdc:invoice.cdc}
      })
      return {status:ready.state,number:ready.serial}
    }
    if(action==='submit') {
      validate(job.xml,env)
      if(!job.xml.includes(cert.raw.toString('base64'))) throw Error('El certificado cambió desde la preparación.')
    }
    return await processTest(db,job.id,action,(op,body)=>sendTest(op,body,{pfx,passphrase}))
  } finally {pfx?.fill(0);db.close()}
}

main(process.argv.slice(2),process.env).then(data=>process.stdout.write(JSON.stringify(data)+'\n')).catch(e=>{
  const message=e instanceof SyntaxError || e.code ? 'Revisá archivos, permisos y configuración de la prueba.' : e.message
  process.stderr.write(message+'\n')
  process.exitCode=1
})
