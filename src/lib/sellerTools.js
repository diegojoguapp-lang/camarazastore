import { resalePrices } from './resellerCatalog.js'

export function phone(value) {
  const digits = String(value).replace(/\D/g,'')
  return digits.startsWith('0') ? '595'+digits.slice(1) : /^9\d{8}$/.test(digits) ? '595'+digits : digits
}
export const digits = text => Number(String(text).replace(/\D/g,'')) || 0
export const moneyInput = value => value ? Number(value).toLocaleString('es-PY') : ''
export const normalize = value => String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
export const shopSlug = value => normalize(value).replace(/[^a-z0-9]+/g,'-').slice(0,38).replace(/^-|-$/g,'')
export const clientPrice = p => p.own && p.own >= p.wholesale_price ? p.own : resalePrices(p).suggested
export const topics = {top:'Más vendidos',gain:'Mayor ganancia',new:'Recién llegados',stock:'Con mucho stock',gift:'Para regalar',trend:'En tendencia'}
export function recommendations(rows, key, budget = 0) {
  const score = {
    top: p => p.recent,
    gain: p => resalePrices(p).profit,
    new: p => Date.parse(p.published || p.created_at),
    stock: p => p.track_inventory === false ? 0 : p.available_stock_quantity,
    gift: p => p.gift && (!budget || clientPrice(p) <= budget) ? clientPrice(p) : 0,
    trend: p => p.recent >= 3 ? p.recent - p.prior : 0
  }[key] || (() => 0)
  return rows.filter(p => resalePrices(p).profit != null && score(p) > 0)
    .sort((a,b) => score(b)-score(a) || a.name.localeCompare(b.name,'es'))
}

export function reconcile(cart, products) {
  let changed = false
  const lines = []
  for (const row of cart) {
    const item = products.find(p => p.id === row.id)
    if (!item || !Number.isInteger(row.qty) || row.qty < 1) { changed = true; continue }
    if (item.price !== row.price || row.qty > item.available) changed = true
    lines.push({ ...item, qty: Math.min(row.qty,item.available) })
  }
  return { changed, lines, total: lines.reduce((sum,p) => sum+p.price*p.qty,0) }
}

export function answer(query, products, fmt) {
  const q = normalize(query)
  const match = q.match(/\b\d[\d., ]*\s*(?:mil\b|k\b|millon(?:es)?\b)?/)
  const budget = match ? digits(match[0]) * (/millon/.test(match[0]) ? 1e6 : /mil|k/.test(match[0]) ? 1e3 : 1) : 0
  const expensive = /car[oa]\b|costos[oa]\b|objecion|descuento/.test(q)
  const gift = /regal/.test(q)
  const condition = /garantia|envio|entrega|devolucion|delivery/.test(q)
  const pool = products.filter(p => clientPrice(p) > 0 && (!budget || clientPrice(p) <= budget))
  const terms = q.replace(match?.[0] || '','').split(/\W+/).filter(t => t.length>2 && !/^(para|por|con|del|una|que|quiero|precio|hasta|regalo|regalar|entrega|garantia|delivery|envio|devolucion|tiene|presupuesto|comparar|compara|cuanto|sale|caro|cliente|dijeron|buscar|opciones|recomendas|puedo|comprar|vender|dos)$/.test(t))
  const score = p => terms.filter(t=>normalize([p.name,p.model,p.category,p.brand].join(' ')).includes(t)).length
  const options = pool.filter(p=>(!gift || p.gift) && (!terms.length || score(p)>0))
  options.sort((a,b)=>score(b)-score(a) || (budget ? clientPrice(b)-clientPrice(a) : b.recent-a.recent))
  if (expensive) return { message:'Entiendo. ¿Hasta cuánto querés gastar? Puedo mostrarte otras opciones dentro de tu presupuesto.', items:[] }
  if (condition && (!terms.length || !options.length)) return { hint:'Escribí también el nombre del producto. Por ejemplo, “garantía del dron”.' }
  if (!budget && !terms.length && !gift) return { hint:'¿Qué producto o presupuesto tenés en mente? Probá con “comparar dos linternas” o “hasta 150 mil”.' }
  if (!options.length && gift && !products.some(p=>p.gift)) return { hint:'Todavía no hay regalos seleccionados. Probá con “hasta 150 mil” para ver otras opciones.' }
  if (!options.length) return { hint:'No encontré coincidencias. Probá con otra palabra o un presupuesto diferente.' }
  const items = options.slice(0,condition ? 1 : 2)
  return { items, condition: condition && q, hint: budget ? 'Opciones hasta '+fmt(budget) : 'Para tu cliente',
    message:condition ? '' : items.map(p => p.name+' · '+fmt(clientPrice(p))).join('\n')+'\n¿Te gustaría que te pase más fotos?' }
}
