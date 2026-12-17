import { demoInvoice } from './billing.js'

export function sifenExample() {
  const issuer={document:'44444401-7',name:'Emisor de ejemplo',address:'Domicilio de ejemplo',
    email:'ejemplo@example.com',branch:'001',point:'001'}
  const buyer={type:'ci',document:'1234567',name:'Comprador de ejemplo'}
  const profile={house:'0',phone:'021123456',department:'1',cityCode:'1',city:'ASUNCION (DISTRITO)',
    activityCode:'46510',activity:'COMERCIO AL POR MAYOR DE EQUIPOS INFORMÁTICOS Y SOFTWARE',start:'2025-01-01'}
  return {doc:{...demoInvoice('Cliente final'),issuer,buyer},profile,options:{presence:1}}
}
