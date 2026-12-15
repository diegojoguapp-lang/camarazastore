// Prices in whole guaraníes already include VAT. Round once per rate for the
// rehearsal, never add the tax to the charge or post this estimate to the ledger.
export const rateName = value => value == null ? 'Por definir' : value === 0 ? 'Exento' : 'IVA '+value+' %'
export function breakdown(items, total) {
  const base = {0:0,5:0,10:0}
  if (!items.length || !Number.isSafeInteger(total) || total <= 0) return null
  for (const line of items) {
    if (![0,5,10].includes(line.rate) || !Number.isSafeInteger(line.amount) || line.amount < 0 || !(line.qty>0)) return null
    base[line.rate] += line.amount
  }
  if (base[0]+base[5]+base[10] !== total) return null
  const five = Math.round(base[5]/21)
  const ten = Math.round(base[10]/11)
  return {five,ten,total:five+ten,exempt:base[0],gross5:base[5],gross10:base[10]}
}
export const statusName = {todo:'Sin simular',preview:'Simulada',credit:'Con nota de crédito',void:'Anulada'}
export function localMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',timeZone:'America/Asuncion'}).formatToParts(now)
  return ['year','month'].map(k=>parts.find(p=>p.type===k).value).join('-')
}
export function demoInvoice(channel) {
  return {number:0,saleStatus:'delivered_paid',channel,method:'cash',canSimulate:true,admin:true,issuer:{name:'Camaraza Store'},
    buyer:{name:'Cliente de ejemplo',type:'ci',document:'0000000'},total:220000,
    items:[{item:'demo1',qty:1,name:'Auriculares de ejemplo',amount:110000,price:110000,rate:10},
      {item:'demo2',qty:2,name:'Producto de ejemplo',amount:105000,price:52500,rate:5},
      {item:'demo3',qty:1,name:'Artículo exento de ejemplo',amount:5000,price:5000,rate:0}]}
}
export function summarize(rows) {
  return rows.reduce((s,r)=>{
    if(r.status==='todo') s.pending++
    else if(r.status==='preview') {s.active++;s.amount+=r.total;s.tax+=r.vat.total}
    else s.adjusted++
    return s
  },{pending:0,active:0,amount:0,tax:0,adjusted:0})
}
export function exportRows(rows) {
  const lines = [['SIMULACIÓN SIN VALOR FISCAL','Fecha de cobro (Paraguay)','Venta','Canal','Cliente','Prueba','Total Gs.','Exento','IVA 5%','IVA 10%','IVA incluido','Ajuste']]
  for (const r of rows) lines.push(['PRUEBA',new Date(r.date).toLocaleString('es-PY',{timeZone:'America/Asuncion'}),r.number,r.channel,r.name,statusName[r.status],r.total,
    r.vat?.exempt,r.vat?.five,r.vat?.ten,r.vat?.total,r.adjustedAt && new Date(r.adjustedAt).toLocaleString('es-PY',{timeZone:'America/Asuncion'})])
  const cell = v => '"' + String(v??'').replace(/^\s*[=+\-@]/,"'$&").replaceAll('"','""') + '"'
  return '\ufeff'+lines.map(line=>line.map(cell).join(';')).join('\r\n')
}
