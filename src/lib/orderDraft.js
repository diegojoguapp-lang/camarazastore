// Keep only the last explicitly prepared order in this tab. No backend order or stock movement.
const key = 'camz:reseller-whatsapp:v1'

export function clearOrderDraft() {
  try { sessionStorage.removeItem(key) } catch { /* Private browsing */ }
}

export function saveOrderDraft(account, product, order) {
  const values = { ...order }
  if (order.invoice !== 'yes') Object.assign(values, { business: '', ruc: '', email: '' })
  if (order.payment !== 'cash' || order.change !== 'yes') Object.assign(values, { change: 'no', tender: '' })
  if (order.route === 'pickup') Object.assign(values, { city: '', address: '', fee: '', from: '', until: '' })
  if (order.route !== 'parcel') values.agency = ''
  try {
    sessionStorage.setItem(key, JSON.stringify({ account, productId: product.id, values }))
    return true
  } catch { return false }
}

export function readOrderDraft(account, product, defaults) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key))
    if (!account || !saved || saved.account !== account || product.id !== saved.productId) return null
    const values = { ...defaults }
    for (const field of Object.keys(values)) {
      const value = saved.values[field]
      if (typeof value !== typeof defaults[field]) return null
      values[field] = value
    }
    if (!['delivery', 'pickup', 'parcel'].includes(values.route) || !['cash', 'bank'].includes(values.payment)
      || !['yes', 'no'].includes(values.change) || !['yes', 'no'].includes(values.invoice)
      || !Number.isSafeInteger(values.qty) || values.qty < 1) return null
    return values
  } catch { return null }
}
