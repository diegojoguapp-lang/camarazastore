import assert from 'node:assert/strict'
import test from 'node:test'
import { checkDigit, eanBars, internalBarcode } from '../src/lib/barcode.js'

test('la etiqueta conserva los ceros iniciales y codifica las 95 barras y espacios de EAN-13', () => {
  assert.equal(checkDigit('400638133393'), '1')
  const bars = eanBars('4006381333931')
  assert.equal(bars.length, 95)
  assert.equal(bars.slice(0, 3), '101')
  assert.equal(bars.slice(45, 50), '01010')
  assert.equal(bars.slice(-3), '101')
  assert.equal(eanBars('0123456789012').length, 95)
  assert.equal(eanBars('4006381333930'), null)
  assert.equal(eanBars('SKU-001'), null)
})

test('un código generado para el local pasa la validación de la etiqueta', () => {
  const code = internalBarcode()
  assert.match(code, /^29\d{11}$/)
  assert.equal(eanBars(code).length, 95)
})
