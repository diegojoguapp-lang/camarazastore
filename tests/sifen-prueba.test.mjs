import test from 'node:test'
import assert from 'node:assert/strict'
import { buildInquiry, readStatus, checkConnection } from '../scripts/sifen-prueba.mjs'

test('SIFEN de prueba queda desactivado si falta configuración', async () => {
  await assert.rejects(checkConnection({}),/desactivada/)
  await assert.rejects(checkConnection({SIFEN_TEST_PFX:'x',SIFEN_TEST_RUC:'12345',SIFEN_TEST_PASSWORD:'y'}),/desactivada/)
})
test('la consulta SOAP solo admite RUC sin DV y secuencia de hasta 15 cifras', () => {
  const body = buildInquiry('1234567','1')
  assert.match(body, /<dId>1<\/dId><dRUCCons>1234567<\/dRUCCons>/)
  assert.ok(!body.includes('<rDE'))
  for (const ruc of ['1234','12345678-9','<x>','123456789']) assert.throws(()=>buildInquiry(ruc,'1'))
  for (const seq of ['0','-1','1234567890123456']) assert.throws(()=>buildInquiry('12345678',seq))
})
test('la respuesta no divulga datos personales y descarta fallos y estados ambiguos', () => {
  const wrap = content => '<s:rResEnviConsRUC xmlns:s="http://ekuatia.set.gov.py/sifen/xsd">'+content+'</s:rResEnviConsRUC>'
  for (const code of ['0500','0501','0502']) {
    const result = readStatus(wrap('<s:dCodRes>'+code+'</s:dCodRes><s:dMsgRes>dato privado</s:dMsgRes>'))
    assert.equal(result.code, code)
    assert.ok(!JSON.stringify(result).includes('privado'))
  }
  const ok = '<dCodRes>0502</dCodRes>'
  for(const xml of [ok, wrap(ok+ok),wrap(''),wrap('<soap:Fault>'+ok+'</soap:Fault>'),wrap('<!DOCTYPE x>'+ok)]) {
    assert.throws(()=>readStatus(xml))
  }
})
