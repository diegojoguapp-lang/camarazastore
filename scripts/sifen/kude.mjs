import qrCode from 'qrcode-generator'
import { DOMParser } from '@xmldom/xmldom'
import { escapeXml as escape, namespace } from '../../src/lib/sifenXml.js'

// Read the signed snapshot so later edits cannot change a reprint.
export function testReceipt({xml,qr}) {
  const root=new DOMParser().parseFromString(xml,'application/xml')
  const get=(tag,parent=root)=>escape(parent.getElementsByTagNameNS(namespace,tag)[0]?.textContent||'')
  if(!qr.startsWith('https://ekuatia.set.gov.py/consultas-test/qr?')||escape(qr)!==get('dCarQR')) throw Error('QR de prueba inválido.')
  const cdc=escape(root.getElementsByTagNameNS(namespace,'DE')[0].getAttribute('Id')).match(/.{4}/g).join(' ')
  const code=qrCode(0,'M')
  code.addData(qr)
  code.make()
  const money=v=>Number(v).toLocaleString('es-PY',{maximumFractionDigits:8})
  const row=(a,b)=>'<div><span>'+a+'</span><b>'+b+'</b></div>'
  const map=(tag,f)=>Array.from(root.getElementsByTagNameNS(namespace,tag),f).join('')
  const items=map('gCamItem',item=>'<section>'+get('dDesProSer',item)+
    row(get('dCantProSer',item)+' × '+money(get('dPUniProSer',item))+' · '+get('dTasaIVA',item)+' %',money(get('dTotOpeItem',item)))+'</section>')
  const paid=map('gPaConEIni',p=>row(get('dDesTiPag',p),money(get('dMonTiPag',p))))
  return `<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>Prueba local · Camaraza</title>
<style>
@page{margin:3mm} body{font:13px/1.4 Arial,sans-serif;max-width:70mm;margin:5mm auto;color:black;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
header,footer{text-align:center}section,footer,header{padding:8px 0;break-inside:avoid}
div{display:flex;justify-content:space-between;gap:4px;flex-wrap:wrap}b{white-space:nowrap}h2{font-size:16px}
section,header{border-bottom:1px dashed}svg{display:block;width:47mm;height:47mm;margin:0 auto;shape-rendering:crispEdges}
</style>
<header><strong>PRUEBA · SIN VALOR FISCAL</strong><h2>Factura electrónica · Contado</h2>
${get('dEst')}-${get('dPunExp')}-${get('dNumDoc')} · ${get('dFeEmiDE').replace('T',' ')}
<br>${get('dNomEmi')}<br>RUC ${get('dRucEm')}-${get('dDVEmi')}<br>
${get('dDirEmi')} · ${get('dDesCiuEmi')}<br>${get('dTelEmi')} · ${get('dEmailE')}<br>${get('dDesActEco')}
<br>Timbrado TEST ${get('dNumTim')}<br>Desde ${get('dFeIniT')}</header>
<section>${get('dNomRec')}<br>${get('dRucRec')?'RUC '+get('dRucRec')+'-'+get('dDVRec'):'CI '+get('dNumIDRec')}</section>
${items}<section>${paid}<h2>${row('Total Gs.',money(get('dTotGralOpe')))}</h2>
${row('Exento',money(get('dSubExe')))}${row('IVA 5 %',money(get('dIVA5')))}${row('IVA 10 %',money(get('dIVA10')))}
${row('IVA incluido',money(get('dTotIVA')))}</section>
<footer>CDC de prueba<br>${cdc}
${code.createSvgTag({cellSize:2,margin:Math.ceil(code.getModuleCount()*0.22),scalable:true})}
QR de prueba · Sin validez fiscal</footer></html>`
}
