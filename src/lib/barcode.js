const odd = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
]
const parity = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
]
const invert = (bits) => Array.from(bits, (c) => (c === '0' ? '1' : '0')).join('')

export function checkDigit(digits) {
  if (!/^\d{12}$/.test(digits)) throw new Error('Se requieren doce dígitos.')
  const sum = Array.from(digits, (d, i) => Number(d) * (i % 2 ? 3 : 1)).reduce((a, b) => a + b, 0)
  return String((10 - (sum % 10)) % 10)
}
export function internalBarcode() {
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  const digits = '29' + Array.from(bytes, (b) => String(b % 10)).join('')
  return digits + checkDigit(digits)
}
export function eanBars(value) {
  if (!/^\d{13}$/.test(value) || checkDigit(value.slice(0, 12)) !== value[12]) return null
  const left = Array.from(value.slice(1, 7), (d, i) =>
    parity[value[0]][i] === 'L' ? odd[d] : Array.from(invert(odd[d])).reverse().join(''),
  ).join('')
  return '101' + left + '01010' + Array.from(value.slice(7), (d) => invert(odd[d])).join('') + '101'
}
export function printBarcode(name, code) {
  printBarcodeLabels([{ name, code, quantity: 1 }])
}

export function printBarcodeLabels(items) {
  const count = items.reduce((total, item) => total + item.quantity, 0)
  if (!items.length || items.some(item => !eanBars(item.code) || !Number.isInteger(item.quantity) || item.quantity < 1) || count > 1000) {
    throw new Error('Elegí entre 1 y 1.000 etiquetas con código EAN-13 válido por impresión.')
  }
  const popup = window.open('', '_blank', 'width=480,height=360')
  if (!popup) throw new Error('Permití la ventana de impresión de etiquetas.')
  popup.opener = null
  const doc = popup.document
  doc.title = 'Etiquetas de productos'
  const css = doc.createElement('style')
  css.textContent =
    '@page{margin:2mm}section{width:46mm;text-align:center;font:12px sans-serif}canvas{display:block;width:46mm;height:22mm;margin-top:2mm}body{margin:0}section{break-after:page;break-inside:avoid}section:last-child{break-after:auto}'
  doc.head.append(css)
  for (const { name, code, quantity } of items) {
    const bits = eanBars(code)
    for (let i = 0; i < quantity; i++) {
      const label = doc.createElement('section'),
        title = doc.createElement('strong'),
        value = doc.createElement('div'),
        canvas = doc.createElement('canvas')
      title.textContent = name
      value.textContent = code
      canvas.width = 117 * 4
      canvas.height = 260
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#000'
      Array.from(bits).forEach((b, i) => {
        if (b === '1') ctx.fillRect((i + 11) * 4, 0, 4, canvas.height)
      })
      label.append(title, canvas, value)
      doc.body.append(label)
    }
  }
  popup.focus()
  popup.print()
}
