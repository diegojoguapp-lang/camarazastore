const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function webInquiryFooter(items, reference) {
  return ['Consulta web: ' + reference, 'Artículos: ' + items.map(item => item.id + '/' + item.quantity).join(' ')]
}

export function readWebInquiry(text) {
  const rows = text.trim().split(/\r?\n/).map(row => row.trim())
  const reference = rows.at(-2)?.match(/^Consulta web: (\S+)$/i)?.[1]
  if (!uuid.test(reference || '')) throw new Error('Pegá el mensaje completo con su referencia de consulta web.')
  const entries = rows.at(-1)?.match(/^Artículos: (.+)$/i)?.[1].split(/\s+/) || []
  const seen = new Set()
  const lines = entries.map(entry => {
    const [id, quantity, extra] = entry.split('/')
    const key = id.toLowerCase()
    if (!uuid.test(id) || !/^[1-9]\d{0,3}$/.test(quantity) || extra !== undefined || seen.has(key)) {
      throw new Error('Revisá los artículos y las cantidades del mensaje.')
    }
    seen.add(key)
    return [key, Number(quantity)]
  })
  if (!lines.length) throw new Error('La consulta no incluye artículos.')
  return {reference: reference.toLowerCase(), lines}
}
