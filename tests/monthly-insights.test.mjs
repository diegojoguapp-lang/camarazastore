import test from 'node:test'
import assert from 'node:assert/strict'
import { allocateTreasury,daysOfStock } from '../src/lib/monthlyInsights.js'

test('cada guaraní de tesorería cubre una sola cuota, por vencimiento y luego por nombre',()=>{
  const debts=[['Alquiler',10,600],['Luz',null,100],['Itaú',9,400],['Familiar',25,0]]
    .map(([name,due_by,pending])=>({name,item_key:name,due_by,pending}))
  const coverage=allocateTreasury(debts,700)
  assert.deepEqual(coverage.get('Itaú'),{covered:400,missing:0})
  assert.deepEqual(coverage.get('Alquiler'),{covered:300,missing:300})
  assert.deepEqual(coverage.get('Luz'),{covered:0,missing:100})
  assert.deepEqual(coverage.get('Familiar'),{covered:0,missing:0})
})
test('la cobertura distingue agotado, sin control, sin ventas y fracciones de día',()=>{
  for(const [stock,units30,expected] of [[0,0,0],[null,12,null],[12,0,null],[9,30,9],[1,60,0.5]])
    assert.equal(daysOfStock({stock,units30}),expected)
})
