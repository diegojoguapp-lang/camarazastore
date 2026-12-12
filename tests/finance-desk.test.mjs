import test from 'node:test'
import assert from 'node:assert/strict'
import { accountsWithDrawers, accountHistory, joinTransfers, salesTarget } from '../src/lib/financeDesk.js'
import { monthEconomics } from '../src/lib/salesPace.js'

const today='2026-12-12'
const accounts=[
  {id:'bank',is_active:true,current_balance:200},
  {id:'cash',is_active:true,current_balance:100},
  {id:'old',is_active:false,current_balance:150}
]
test('tesorería suma los turnos sin duplicar el saldo de la cuenta',()=>{
  const funds=[10,20].map(in_drawer=>({account_id:'cash',account_total:120,in_drawer,uses_float:true}))
  const balances=accountsWithDrawers(accounts,funds)
  const result=accountHistory(balances,[],today,today)
  assert.deepEqual(result.total,[320])
  assert.equal(result.held,30)
  funds[0].uses_float=false
  assert.equal(accountsWithDrawers(accounts,funds)[1].inDrawer,120)
})
test('una transferencia mueve los saldos individuales y no cambia el total ni el flujo',()=>{
  const items=[
    {transfer_id:'t',account_id:'bank',business_day:today,movement_type:'transfer_in',direction:'income',amount:40},
    {transfer_id:'t',account_id:'cash',business_day:today,movement_type:'transfer_out',direction:'expense',amount:40},
    {account_id:'cash',business_day:'2026-12-11',direction:'income',amount:70},
    {account_id:'old',business_day:'2026-12-11',direction:'expense',amount:90}
  ]
  const data=accountHistory(accountsWithDrawers(accounts,[]),items,'2026-12-10',today)
  assert.deepEqual(data.total,[230,300,300])
  assert.deepEqual(data.history.get('bank'),[160,160,200])
  assert.deepEqual(data.history.get('cash'),[70,140,100])
  assert.equal(data.flow.income,70)
  assert.equal(data.flow.expense,0)
  assert.equal(joinTransfers(items).length,3)
  assert.equal(joinTransfers(items)[0].destination.account_id,'bank')
  assert.equal(joinTransfers(items.slice(1)).length,3)
})
const data={today,entries:[],items:[],contribution:50,revenue:100,orders:1,ledger:{
  [today]:{gross:90,collected:100,profit:50,spent:0,orders:1,units:3}
}}
test('los plazos respetan fines de semana, cierre de mes y el redondeo del plan',()=>{
  const model=monthEconomics(data,'2026-12','mon-sat')
  const week=salesTarget(data,'2026-12','mon-sat',model,'week')
  assert.equal(week.days,1)
  assert.equal(week.amount,Math.round(model.plan.remainingSales/model.plan.days))
  assert.equal(week.units,Math.ceil(week.amount*3/100))
  assert.equal(salesTarget(data,'2026-12','mon-sat',model,'month').amount,model.plan.remainingSales)
  const end={...data,today:'2026-12-31'}
  const last=monthEconomics(end,'2026-12','all')
  assert.equal(salesTarget(end,'2026-12','all',last,'week').amount,last.plan.remainingSales)
})
test('un período sin margen no inventa ventas, unidades ni pedidos',()=>{
  const noSales={...data,orders:0,revenue:0,contribution:0,ledger:{}}
  const model=monthEconomics(noSales,'2026-12','all')
  for(const mode of ['day','week','month']){
    const result=salesTarget(noSales,'2026-12','all',model,mode)
    assert.equal(result.amount,null)
    assert.equal(result.orders,null)
    assert.equal(result.units,null)
  }
})
