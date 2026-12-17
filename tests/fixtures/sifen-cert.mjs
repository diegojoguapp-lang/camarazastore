import { Buffer } from 'node:buffer'
import { generateKeyPairSync } from 'node:crypto'
import forge from 'node-forge'

// Ephemeral keys. Never used by the network client or persisted.
export function mockPfx(password,expired=false,forRuc=null) {
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  const key=forge.pki.privateKeyFromPem(privateKey.export({type:'pkcs8',format:'pem'}))
  const cert=forge.pki.createCertificate()
  cert.serialNumber='01'
  cert.publicKey=forge.pki.publicKeyFromPem(publicKey.export({type:'spki',format:'pem'}))
  cert.validity.notBefore=new Date(Date.now()-86400000)
  cert.validity.notAfter=new Date(Date.now()+(expired?-1:1)*3600000)
  cert.setSubject([{name:'commonName',value:'SIMULACION LOCAL'}])
  cert.setIssuer(forRuc?[{name:'commonName',value:'TEST CA'}]:cert.subject.attributes)
  const extensions=[{name:'basicConstraints',cA:false}]
  if(forRuc) {
    const {create,oidToDer,toDer}=forge.asn1
    const san=create(0,16,true,[create(128,0,true,[
      create(0,6,false,oidToDer('2.5.4.5').getBytes()),
      create(128,0,true,[create(0,12,false,'RUC'+forRuc)])
    ])])
    extensions.push({name:'keyUsage',digitalSignature:true,nonRepudiation:true},
      {name:'extKeyUsage',clientAuth:true},{id:'2.5.29.17',value:toDer(san).getBytes()})
  }
  cert.setExtensions(extensions)
  cert.sign(forRuc?forge.pki.rsa.generateKeyPair(2048).privateKey:key,forge.md.sha256.create())
  const blob=forge.pkcs12.toPkcs12Asn1(key,[cert],password,{algorithm:'aes256'})
  return Buffer.from(forge.asn1.toDer(blob).getBytes(),'binary')
}
