import test from 'node:test'
import assert from 'node:assert/strict'
import { activeTotal, walletDraft, previewWallet } from '../src/lib/accountWallet.js'
import { movementFlow } from '../src/lib/financeCharts.js'
import { accountHistory } from '../src/lib/financeDesk.js'

const accounts=[
  {id:'cash',name:'Efectivo',is_active:true,current_balance:10550000,inDrawer:300000},
  {id:'bank',name:'Banco QA',is_active:true,current_balance:25000000,inDrawer:0},
  {id:'hidden',name:'Cuenta vieja',is_active:false,current_balance:1000000,inDrawer:0}
]
const draft=(kind,amount,opts={})=>previewWallet(accounts,{...walletDraft(kind,accounts),amount:String(amount),...opts})

test('total activo cuenta la caja una sola vez y ajusta únicamente la diferencia',()=>{
  assert.equal(activeTotal(accounts),35550000)
  assert.equal(walletDraft('total',accounts).amount,'35550000')
  const changed=draft('total',35000000)
  assert.equal(changed.delta,-550000)
  assert.equal(changed.next,10000000)
  assert.equal(changed.newTotal,35000000)
  assert.equal(changed.action.expectedBalance,10550000)
  assert.equal(changed.action.expectedTotal,35550000)
  assert.equal(draft('total',35550000).action,null)
  assert.equal(draft('total',5000000).action,null)
  assert.equal(draft('total',36000000,{account:'bank'}).next,25450000)
})
test('saldo real admite cero, respeta el turno y bloquea datos inválidos',()=>{
  assert.equal(draft('adjust',0,{account:'bank'}).newTotal,10550000)
  assert.equal(draft('adjust',299999).action,null)
  assert.equal(draft('out',10250000).next,300000)
  assert.equal(draft('out',10250001).action,null)
  assert.equal(draft('move',10550000).action,null)
  assert.equal(draft('out',1,{account:'hidden'}).action,null)
  for (const bad of ['','-5',0,'3.4','abc',1e12,'1e4'])assert.equal(draft('in',bad).action,null)
  assert.equal(draft('in',10000).newTotal,35560000)
  assert.equal(draft('expense',15000).newTotal,35535000)
})
test('las transferencias conservan el total y validan las dos cuentas',()=>{
  const transfer=draft('move',200000)
  assert.equal(transfer.next,10350000)
  assert.equal(transfer.action.expectedDestination,25000000)
  assert.equal(transfer.newTotal,transfer.total)
  for(const destination of ['hidden','cash',''])assert.equal(draft('move',1,{destination}).action,null)
})
test('crear cuenta suma su saldo inicial una sola vez y evita duplicados',()=>{
  assert.equal(draft('create',0,{name:' cuenta VIEJA '}).action,null)
  assert.equal(draft('create',10000,{name:'Nueva'}).newTotal,35560000)
  assert.equal(draft('create',0,{name:'Nueva'}).newTotal,35550000)
})
test('los ajustes explican el saldo histórico sin inflar el flujo diario',()=>{
  const day='2026-12-16'
  const rows=[['wallet_adjustment',300],['wallet_withdrawal',50]].map(([source_type,amount])=>({
    account_id:'cash',business_day:day,direction:'expense',movement_type:'cash_adjustment',source_type,amount
  }))
  assert.equal(movementFlow(rows,day,day).expense,50)
  assert.equal(accountHistory(accounts,rows,day,day).start,35550350)
})
