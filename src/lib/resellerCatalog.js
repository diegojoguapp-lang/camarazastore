export const catalogSorts = [
  ['priority', 'Recomendados'], ['recent', 'Más recientes'], ['profit_desc', 'Mayor ganancia'], ['name', 'Nombre (A–Z)']
]

export function possibleProfit(product, price = product.suggested_price) {
  const base = product.wholesale_price
  if (base == null || base === '' || price == null || price === '') return null
  const amount = Number(price) - Number(base)
  return Number(base) >= 0 && Number.isSafeInteger(amount) && amount >= 0 ? amount : null
}

function searchable(value) {
  return String(value ?? '').toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

export function catalogAvailability(product) {
  const status = product.public_stock_status
  const quantity = product.available_stock_quantity
  if (product.track_inventory !== false && quantity != null && quantity !== '' && Number.isFinite(Number(quantity))) {
    const units = Number(quantity)
    if (units <= 0) return { state: 'sold_out', label: 'Sin stock' }
    if (status === 'ultimas_unidades') return { state: 'available', label: 'Últimas unidades (' + units + ')' }
    return { state: 'available', label: units === 1 ? '1 disponible' : units + ' disponibles' }
  }
  if (status === 'agotado' || product.internal_status === 'sold_out') return { state: 'sold_out', label: 'Sin stock' }
  if (status === 'ultimas_unidades') return { state: 'available', label: 'Últimas unidades' }
  if (status === 'disponible' || (!status && (product.track_inventory === false || product.stock_label === 'Disponible'))) {
    return { state: 'available', label: 'Disponible' }
  }
  return { state: 'consult', label: 'Consultar stock' }
}

export function selectCatalogProducts(products, { search, category, stock, order, savedOnly, saved }) {
  const terms = searchable(search).trim().split(/\s+/).filter(Boolean)
  return products.filter(product => {
    if (savedOnly && !saved.has(product.id)) return false
    if (category && category !== product.category) return false
    if (stock && catalogAvailability(product).state !== stock) return false
    const haystack = searchable([product.name, product.brand, product.model, product.category].filter(Boolean).join(' '))
    return terms.every(term => haystack.includes(term))
  }).sort((a, b) => {
    if (order === 'profit_desc') return (possibleProfit(b) ?? -1) - (possibleProfit(a) ?? -1)
    if (order === 'name') return a.name.localeCompare(b.name, 'es')
    if (order !== 'recent') {
      const priority = Number(b.sort_priority || 0) - Number(a.sort_priority || 0)
      if (priority) return priority
    }
    return new Date(b.created_at || 0) - new Date(a.created_at || 0)
  })
}

export function productFaqs(product) {
  for (const source of [product.faqs, product.faq_items, product.reseller_group_text]) {
    let items = source
    if (typeof items === 'string') {
      try { items = JSON.parse(items) } catch { continue }
    }
    if (!Array.isArray(items)) continue
    const valid = items.filter(item => typeof item?.question === 'string' && item.question.trim() &&
      typeof item.answer === 'string' && item.answer.trim())
    if (valid.length) return valid
  }
  return []
}
