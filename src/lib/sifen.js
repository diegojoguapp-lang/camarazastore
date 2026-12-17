// Subset of SIFEN 150 used by Camaraza: local PYG sales, prices include VAT.
export const departments = [
  '', 'CAPITAL', 'CONCEPCION', 'SAN PEDRO', 'CORDILLERA', 'GUAIRA', 'CAAGUAZU',
  'CAAZAPA', 'ITAPUA', 'MISIONES', 'PARAGUARI', 'ALTO PARANA', 'CENTRAL',
  'NEEMBUCU', 'AMAMBAY', 'PTE. HAYES', 'BOQUERON', 'ALTO PARAGUAY', 'CANINDEYU',
  'CHACO', 'NUEVA ASUNCION'
]

export function dv(digits) {
  if (typeof digits !== 'string' || !/^\d+$/.test(digits)) throw Error('Se necesitan dígitos.')
  let sum = 0
  for (let i=0; i<digits.length; i++) sum += Number(digits[digits.length-1-i]) * (2 + i%10)
  const rest = sum % 11
  return String(rest < 2 ? 0 : 11-rest)
}

export function validRuc(value) {
  return typeof value === 'string' && /^[1-9]\d{4,7}-\d$/.test(value) && dv(value.slice(0,-2))===value.at(-1)
}

export function pyTime(now=new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'America/Asuncion',hourCycle:'h23',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(now)
  const {year,month,day,hour,minute,second}=Object.fromEntries(parts.map(p=>[p.type,p.value]))
  return year+'-'+month+'-'+day+'T'+hour+':'+minute+':'+second
}

const validText = (s,max,min=1)=>typeof s==='string' && s.trim().length>=min && s.length<=max &&
  !/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(s)
const isCode = s=> typeof s==='string' && /^\d{3}$/.test(s) && s!=='000'
const amount = v=>Number.isSafeInteger(v) && v>0 && v<1e15

export function issuerIssues(issuer={}) {
  const issues=[]
  if(!validRuc(issuer.document)) issues.push('RUC del emisor con dígito verificador')
  if(!validText(issuer.name,150,4)) issues.push('Nombre o razón social del emisor')
  if(!validText(issuer.address,200,4)) issues.push('Dirección del local')
  if(!isCode(issuer.branch)||!isCode(issuer.point)) issues.push('Establecimiento y punto de expedición')
  if(!/^[\w.-]+@(?:[\w-]+\.)+[A-Za-z]{2,9}$/.test(issuer.email||'')) issues.push('Correo del emisor')
  return issues
}

export function profileIssues(profile={},allowMissingDate=false) {
  const issues=[]
  if(!/^\d{6,15}$/.test(profile.phone||'')) issues.push('Teléfono del local')
  if(!/^\d{1,6}$/.test(profile.house||'')) issues.push('Número de casa')
  if(!/^([1-9]|1\d|20)$/.test(profile.department||'')) issues.push('Departamento')
  if(!/^[1-9]\d{0,4}$/.test(profile.cityCode||'')||!validText(profile.city,60,2)) issues.push('Código y nombre de ciudad')
  if(!/^[A-Z0-9]{1,8}$/.test(profile.activityCode||'')||!validText(profile.activity,300)) issues.push('Código y descripción de actividad económica')
  const start=profile.start
  if(allowMissingDate&&!start) return issues
  if(!/^\d{4}-\d\d-\d\d$/.test(start||'')||start>pyTime().slice(0,10)||Number.isNaN(Date.parse(start))||
      new Date(start).toISOString().slice(0,10)!==start) issues.push('Inicio de vigencia del timbrado de prueba')
  return issues
}

export function saleIssues(doc, options={}) {
  const issues=[]
  if(doc.saleStatus!=='delivered_paid'||doc.adjustment) issues.push('Se necesita una venta cobrada y entregada, sin anulación ni crédito.')
  const buyer=doc.buyer||{}
  if(!validText(buyer.name,150,4)) issues.push('Revisá el nombre o razón social del comprador.')
  if(buyer.type==='ruc') {
    if(!validRuc(buyer.document)) issues.push('Revisá el RUC del comprador y su dígito verificador.')
    if(![1,2].includes(options.taxpayer)) issues.push('Elegí si el titular del RUC es persona física o jurídica.')
  } else if(buyer.type!=='ci'||!validText(buyer.document,12,3)||!/^[1-9]\d+$/.test(buyer.document)) {
    issues.push('Falta una cédula o un RUC del comprador.')
  }
  if(![1,2,4].includes(options.presence)) issues.push('Indicá cómo se hizo la venta.')
  if(doc.channel==='Reventa'&&options.confirmBuyer!==true) issues.push('Verificá el destinatario y el total cobrado en la reventa.')
  if(!['cash','transfer','mixed'].includes(doc.method)) issues.push('Este medio de pago necesita más datos.')
  if(doc.method==='mixed'&&(!amount(doc.transfer)||doc.transfer>=doc.total)) issues.push('Revisá cuánto se cobró por transferencia y en efectivo.')
  if(!Array.isArray(doc.items)||!doc.items.length||doc.items.length>999) return [...issues,'Verificá la cantidad de líneas.']
  let sum=0
  for(const [index,line] of doc.items.entries()) {
    const prefix='Línea '+(index+1)+' · '
    if(!validText(line.item,50)||!validText(line.name,2000)) issues.push(prefix+'Falta un código o descripción válida.')
    if(![0,5,10].includes(line.rate)) issues.push(prefix+(line.item==='delivery'?'Definí el IVA del envío.':'Definí el IVA del producto.'))
    if(!amount(line.price)||!amount(line.qty)||!amount(line.amount)||line.qty*line.price!==line.amount) issues.push(prefix+'La cantidad y el precio deben coincidir con el subtotal.')
    sum+=line.amount
  }
  if(!amount(doc.total)||sum!==doc.total) issues.push('El total de las líneas debe coincidir con el cobro.')
  return issues
}

// Eight decimal places per line (MT 150, NT 13). No binary floating-point monetary arithmetic.
const scale=100000000n
function decimal(v) {
  const digits=String(v%scale).padStart(8,'0').replace(/0+$/,'')
  return String(v/scale)+(digits?'.'+digits:'')
}
export function vatDetails(items) {
  const gross={0:0,5:0,10:0}, taxes={5:0n,10:0n}, bases={5:0n,10:0n}
  const lines=items.map(({amount:sum,rate})=>{
    if(!amount(sum)||![0,5,10].includes(rate)) throw Error('Revisá los importes y el IVA.')
    gross[rate]+=sum
    if(!rate) return {base:'0',vat:'0'}
    const div=BigInt(100+rate), value=BigInt(sum)*scale
    const base=(value*100n+div/2n)/div
    const vat=value-base
    taxes[rate]+=vat
    bases[rate]+=base
    return {base:decimal(base),vat:decimal(vat)}
  })
  return {lines,gross,five:decimal(taxes[5]),ten:decimal(taxes[10]),total:decimal(taxes[5]+taxes[10]),
    base5:decimal(bases[5]),base10:decimal(bases[10]),base:decimal(bases[5]+bases[10])}
}
