import test from 'node:test'
import assert from 'node:assert/strict'
import { breakdown, demoInvoice, summarize, localMonth, exportRows } from '../src/lib/billing.js'

test('IVA incluido en los totales, sin volver a gravar ni descontar comisiones',()=>{
  for(const channel of ['Cliente final','Mayorista','Reventa']) {
    const {items,total}=demoInvoice(channel)
    assert.deepEqual(breakdown(items,total),{five:5000,ten:10000,total:15000,gross5:105000,gross10:110000,exempt:5000})
    assert.equal(items.reduce((acc,line)=>acc+line.amount,0),total)
  }
})
test('redondeo por tasa y validación del detalle',()=>{
  const good={amount:5,rate:10,qty:1}
  assert.equal(breakdown([good,good],10).ten,1)
  assert.equal(breakdown([good],6),null)
  for (const row of [{rate:null},{amount:1.5},{rate:9},{amount:-5},{qty:0}]) assert.equal(breakdown([{...good,...row}],5),null)
})
test('anulaciones y notas de crédito excluidas, ventas pendientes separadas',()=>{
  const sale={total:110000,vat:{total:10000}}
  assert.deepEqual(summarize(['todo','void','credit','preview'].map(status=>({...sale,status}))),
    {pending:1,active:1,amount:110000,tax:10000,adjusted:2})
})
test('fecha local, leyenda de simulación y protección contra fórmulas al exportar',()=>{
  assert.equal(localMonth(new Date('2026-12-01T01:00:00Z')),'2026-11')
  const csv=exportRows([{date:'2026-12-12',name:'=1+2',number:5,status:'todo'}])
  assert.match(csv,/SIN VALOR FISCAL/)
  assert.ok(csv.includes("'=1+2"))
})
