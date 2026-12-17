import { departments, dv, issuerIssues, profileIssues, pyTime, saleIssues, vatDetails } from './sifen.js'

export const namespace='http://ekuatia.set.gov.py/sifen/xsd'
export const testLabel='DOCUMENTO ELECTRÓNICO SIN VALOR COMERCIAL NI FISCAL - GENERADO EN AMBIENTE DE PRUEBA'

export const escapeXml = v=>String(v).trim().replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&apos;')

// Element names come only from the hardcoded maps below. Arrays preserve repeated groups.
function elements(fields) {
  return Object.entries(fields).map(([tag,value])=>(Array.isArray(value)?value:[value]).map(v=>
    '<'+tag+'>'+(typeof v==='object'?elements(v):escapeXml(v))+'</'+tag+'>').join('')).join('')
}

export function controlCode({document,branch,point},serial,date,security) {
  const [ruc,check]=document.split('-')
  if(!Number.isInteger(serial)||serial<1||serial>9999999||!Number.isInteger(security)||
      security<1||security>999999999||security===serial) throw Error('Numeración o código de seguridad inválido.')
  // 01 Factura, 1 persona física, 1 emisión normal. The sale ID is never a fiscal sequence.
  const body='01'+ruc.padStart(8,'0')+check+branch+point+String(serial).padStart(7,'0')+
    '1'+date.replaceAll('-','')+'1'+String(security).padStart(9,'0')
  if(!/^\d{43}$/.test(body)) throw Error('Revisá los datos para el CDC.')
  return body+dv(body)
}

function buyerFields(buyer,taxpayer) {
  const company=buyer.type==='ruc'
  const [ruc,check]=buyer.document.split('-')
  return {iNatRec:company?1:2,iTiOpe:company?1:2,cPaisRec:'PRY',dDesPaisRe:'Paraguay',
    ...(company?{iTiContRec:taxpayer,dRucRec:ruc,dDVRec:check}:
      {iTipIDRec:1,dDTipIDRec:'Cédula paraguaya',dNumIDRec:buyer.document}),dNomRec:buyer.name}
}

function cashPayments({total,method,transfer}) {
  const bank=method==='mixed'?transfer:method==='transfer'?total:0
  return [[1,'Efectivo',total-bank],[5,'Transferencia',bank]].filter(p=>p[2]>0)
    .map(([iTiPago,dDesTiPag,dMonTiPag])=>({iTiPago,dDesTiPag,dMonTiPag,cMoneTiPag:'PYG',dDMoneTiPag:'Guarani'}))
}

const presenceName={1:'Operación presencial',2:'Operación electrónica',4:'Venta a domicilio'}

// TEST only. No production timbrado, CSC, sequence, signature or secrets in this module.
export function buildTestInvoice(doc,profile,options,{serial,security,now=new Date()}) {
  const stamp=pyTime(now)
  const date=stamp.slice(0,10)
  const {issuer,buyer,items,total}=doc
  const issues=[...issuerIssues(issuer),...profileIssues(profile),...saleIssues(doc,options)]
  if(profile.start>date) issues.push('La emisión precede al inicio de vigencia.')
  if(issues.length) throw Error(issues.join(' · '))
  const [ruc,check]=issuer.document.split('-')
  const cdc=controlCode(issuer,serial,date,security)
  const tax=vatDetails(items)
  const shipping=items.some(l=>l.item==='delivery')
  const timbrado=ruc.padStart(8,'0')
  const number=String(serial).padStart(7,'0')
  const data={
    dDVId:cdc.at(-1),dFecFirma:stamp,dSisFact:1,
    gOpeDE:{iTipEmi:1,dDesTipEmi:'Normal',dCodSeg:String(security).padStart(9,'0')},
    gTimb:{iTiDE:1,dDesTiDE:'Factura electrónica',dNumTim:timbrado,dEst:issuer.branch,
      dPunExp:issuer.point,dNumDoc:number,dFeIniT:profile.start},
    gDatGralOpe:{
      dFeEmiDE:stamp,
      gOpeCom:{iTipTra:shipping?3:1,dDesTipTra:shipping?'Mixto (Venta de mercadería y servicios)':'Venta de mercadería',
        iTImp:1,dDesTImp:'IVA',cMoneOpe:'PYG',dDesMoneOpe:'Guarani'},
      gEmis:{dRucEm:ruc,dDVEmi:check,iTipCont:1,dNomEmi:testLabel,dDirEmi:issuer.address,
        dNumCas:profile.house,cDepEmi:profile.department,dDesDepEmi:departments[profile.department],
        cCiuEmi:profile.cityCode,dDesCiuEmi:profile.city,dTelEmi:profile.phone,dEmailE:issuer.email,
        gActEco:{cActEco:profile.activityCode,dDesActEco:profile.activity}},
      gDatRec:buyerFields(buyer,options.taxpayer)
    },
    gDtipDE:{
      gCamFE:{iIndPres:options.presence,dDesIndPres:presenceName[options.presence]},
      gCamCond:{iCondOpe:1,dDCondOpe:'Contado',gPaConEIni:cashPayments(doc)},
      gCamItem:items.map((item,i)=>({
        dCodInt:item.item,dDesProSer:i===0?testLabel:item.name,cUniMed:77,dDesUniMed:'UNI',dCantProSer:item.qty,
        gValorItem:{dPUniProSer:item.price,dTotBruOpeItem:item.amount,gValorRestaItem:{dTotOpeItem:item.amount}},
        gCamIVA:{iAfecIVA:item.rate?1:3,dDesAfecIVA:item.rate?'Gravado IVA':'Exento',dPropIVA:item.rate?100:0,
          dTasaIVA:item.rate,dBasGravIVA:tax.lines[i].base,dLiqIVAItem:tax.lines[i].vat,dBasExe:0}
      }))
    },
    gTotSub:{dSubExe:tax.gross[0],dSubExo:0,dSub5:tax.gross[5],dSub10:tax.gross[10],dTotOpe:total,
      dTotDesc:0,dTotDescGlotem:0,dTotAntItem:0,dTotAnt:0,dPorcDescTotal:0,dDescTotal:0,dAnticipo:0,dRedon:0,
      dTotGralOpe:total,dIVA5:tax.five,dIVA10:tax.ten,dTotIVA:tax.total,dBaseGrav5:tax.base5,dBaseGrav10:tax.base10,dTBasGraIVA:tax.base}
  }
  const xml='<rDE xmlns="'+namespace+'" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="'+
    namespace+' siRecepDE_v150.xsd"><dVerFor>150</dVerFor><DE Id="'+cdc+'">'+elements(data)+'</DE></rDE>'
  return {xml,cdc,stamp,timbrado,number,tax,total,count:items.length,
    receiver:buyer.type==='ci'?'dNumIDRec='+buyer.document:'dRucRec='+buyer.document.split('-')[0]}
}
