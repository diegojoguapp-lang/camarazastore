import assert from 'node:assert/strict'
import test from 'node:test'
import { readWebInquiry, webInquiryFooter } from '../src/lib/webInquiry.js'

const id = '11111111-1111-1111-1111-111111111111'
const ref = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
test('la importación usa la referencia final y conserva cada cantidad', () => {
  const footer = webInquiryFooter([{id, quantity: 12}], ref)
  assert.deepEqual(readWebInquiry(['Nota: revisar','Consulta web: ' + id,'Artículos: sin valor',...footer].join('\r\n')), {reference:ref, lines:[[id,12]]})
})
test('no permite guardar mensajes incompletos, cantidades inválidas o artículos repetidos', () => {
  for (const article of ['', id + '/0', id + '/1 ' + id + '/3', id + '/2/3', 'articulo/1']) {
    assert.throws(() => readWebInquiry('Consulta web: ' + ref + '\nArtículos: ' + article))
  }
})
