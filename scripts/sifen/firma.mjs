import { Buffer } from 'node:buffer'
import { createHash, createPrivateKey, X509Certificate } from 'node:crypto'
import forge from 'node-forge'
import { SignedXml } from 'xml-crypto'
import { DOMParser } from '@xmldom/xmldom'
import { escapeXml, namespace } from '../../src/lib/sifenXml.js'
import { validRuc } from '../../src/lib/sifen.js'

const ds='http://www.w3.org/2000/09/xmldsig#'
const canonical='http://www.w3.org/TR/2001/REC-xml-c14n-20010315'
const alg='http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'
const digest='http://www.w3.org/2001/04/xmlenc#sha256'
const transforms=[ds+'enveloped-signature','http://www.w3.org/2001/10/xml-exc-c14n#']

// Read a local PKCS#12 in worker memory only. Never trust the certificate included in incoming XML.
export function credentials(pfx,password) {
  if(!pfx?.length||pfx.length>1048576||!password) throw Error('Falta un certificado PKCS#12 válido o su clave.')
  try {
    const p12=forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(pfx.toString('binary')),true,password)
    const bags=p12.safeContents.flatMap(s=>s.safeBags)
    const keys=bags.filter(b=>b.key)
    if(keys.length!==1) throw Error()
    const privateKey=createPrivateKey(forge.pki.privateKeyToPem(keys[0].key))
    const cert=bags.filter(b=>b.cert).map(b=>new X509Certificate(forge.pki.certificateToPem(b.cert)))
      .find(c=>c.checkPrivateKey(privateKey)&&!c.ca)
    if(!cert||privateKey.asymmetricKeyType!=='rsa'||privateKey.asymmetricKeyDetails.modulusLength<2048||
      Date.now()<Date.parse(cert.validFrom)||Date.now()>Date.parse(cert.validTo)) throw Error()
    return {privateKey,publicCert:cert.toString()}
  } catch {
    throw Error('Revisá la contraseña, la vigencia y el par de claves RSA del certificado de prueba.')
  }
}

// Local preflight for the unipersonal issuer, not chain validation or a revocation check.
export function checkIssuer(publicCert,document) {
  const leaf=forge.pki.certificateFromPem(publicCert)
  const usage=leaf.getExtension('keyUsage')
  if(!usage?.digitalSignature||!usage.nonRepudiation||!leaf.getExtension('extKeyUsage')?.clientAuth)
    throw Error('El certificado debe admitir firma, no repudio y autenticación de cliente.')
  const names=leaf.getExtension('subjectAltName')
  // otherName / directoryName can both carry the serialNumber OID.
  function findRuc(node) {
    if(!Array.isArray(node.value)) return false
    const [oid,value]=node.value
    if(oid?.type===forge.asn1.Type.OID && forge.asn1.derToOid(oid.value)==='2.5.4.5') {
      const data=Array.isArray(value?.value)?value.value[0]:value
      return data?.value==='RUC'+document
    }
    return node.value.some(findRuc)
  }
  if(!validRuc(document)||!names||!findRuc(forge.asn1.fromDer(names.value)))
    throw Error('No se pudo validar el RUC del emisor en el certificado de persona física.')
  const cert=new X509Certificate(publicCert)
  if(cert.checkIssued(cert)) throw Error('Un certificado local solo sirve para las pruebas sin conexión.')
  return {status:'Controles locales correctos. Falta validación del SIFEN.',expires:cert.validTo}
}

// Public TEST pair from DNIT's Guía de pruebas, section 2. No production key accepted.
export function testQr({cdc,stamp,receiver,total,tax,count},digestValue) {
  const hex=v=>Buffer.from(v,'utf8').toString('hex')
  const query='nVersion=150&Id='+cdc+'&dFeEmiDE='+hex(stamp)+'&'+receiver+
    '&dTotGralOpe='+total+'&dTotIVA='+tax.total+'&cItems='+count+'&DigestValue='+hex(digestValue)+'&IdCSC=0001'
  const hash=createHash('sha256').update(query+'ABCD0000000000000000000000000000').digest('hex')
  return 'https://ekuatia.set.gov.py/consultas-test/qr?'+query+'&cHashQR='+hash
}

function single(root,ns,tag) {
  const found=root.getElementsByTagNameNS(ns,tag)
  if(found.length!==1) throw Error('Estructura de firma inválida.')
  return found[0]
}

export function verifySigned(invoice,xml,publicCert) {
  const dom=new DOMParser({onError(){throw Error('XML no válido.')}}).parseFromString(xml,'application/xml')
  const signature=single(dom,ds,'Signature')
  const ref=single(signature,ds,'Reference')
  const qr=single(dom,namespace,'dCarQR').textContent
  if(ref.getAttribute('URI')!=='#'+invoice.cdc||single(dom,namespace,'DE').getAttribute('Id')!==invoice.cdc||
    single(signature,ds,'SignatureMethod').getAttribute('Algorithm')!==alg||
    single(signature,ds,'DigestMethod').getAttribute('Algorithm')!==digest||
    single(signature,ds,'CanonicalizationMethod').getAttribute('Algorithm')!==canonical||
    Array.from(signature.getElementsByTagNameNS(ds,'Transform'),t=>t.getAttribute('Algorithm')).join()!==transforms.join()||
    qr!==testQr(invoice,single(signature,ds,'DigestValue').textContent)) throw Error('Firma o QR no coinciden con el documento.')
  const check=new SignedXml({publicCert,getCertFromKeyInfo:()=>null})
  check.loadSignature(signature)
  if(!check.checkSignature(xml)||check.getSignedReferences().length!==1) throw Error('No se pudo verificar la firma.')
}

export function signTestInvoice(invoice,{privateKey,publicCert}) {
  const signer=new SignedXml({privateKey,publicCert,signatureAlgorithm:alg,canonicalizationAlgorithm:canonical})
  signer.addReference({xpath:"/*[local-name()='rDE']/*[local-name()='DE']",transforms:[...transforms],digestAlgorithm:digest})
  signer.computeSignature(invoice.xml)
  const signed=signer.getSignedXml()
  const qr=testQr(invoice,signed.match(/<DigestValue>([^<]+)<\/DigestValue>/)[1])
  const xml=signed.replace('</rDE>','<gCamFuFD><dCarQR>'+escapeXml(qr)+'</dCarQR></gCamFuFD></rDE>')
  verifySigned(invoice,xml,publicCert)
  return {xml,qr}
}
