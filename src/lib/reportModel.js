import { businessDate, shiftDate } from './operationDates.js'
import { saleCode } from './businessOperations.js'

export const periods = [
  ['month','Este mes'], ['today','Hoy'], ['week','Esta semana'], ['7d','Últimos 7 días'],
  ['30d','Últimos 30 días'], ['last','Mes anterior'], ['custom','Personalizado']
]

export function reportFilter(period, today = businessDate()) {
  if (period === 'last') {
    const to = shiftDate(today.slice(0,7) + '-01', -1)
    return { period:'custom', from:to.slice(0,7) + '-01', to }
  }
  if (period === '7d' || period === '30d') {
    return { period:'custom', from:shiftDate(today, period === '7d' ? -6 : -29), to:today }
  }
  return { period }
}

export function comparisonRange({date_from, date_to}) {
  const length = (Date.parse(date_to) - Date.parse(date_from)) / 86400000 + 1
  return { period:'custom', from:shiftDate(date_from, -length), to:shiftDate(date_from, -1) }
}

export const margin = (profit, revenue) => Number(revenue) ? 100 * profit / revenue : null
export const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] ?? 0), 0)
const channels = {direct:'Cliente final', reseller:'Revendedores', wholesale:'Mayoristas'}
export function reportSummary(data) {
  const parts = (data.channels || []).map(row => ({
    ...row, name:channels[row.kind] || row.kind, margin:margin(row.operating_profit, row.revenue)
  }))
  return {
    ...data, channels:parts, products:data.products || [], resellers:data.resellers || [],
    cancellation_reasons:data.cancellation_reasons || [],
    average: Number(data.delivered_count) ? Math.round(data.revenue / data.delivered_count) : 0,
    margin:margin(data.operating_profit, data.revenue),
    commissions_generated:data.commissions_generated ?? sum(parts, 'commissions_generated'),
    flow:data.cash_income - data.cash_expense
  }
}

export function change(key, value, previous) {
  if (previous == null || value == null) return {text:'Sin base'}
  const delta = value - previous
  if (!delta) return {text:'Sin cambio'}
  const absolute = Math.abs(delta)
  const unit = key === 'margin' ? ' pp' : key === 'cancelled_count' ? '' : ' %'
  if (unit === ' %' && !Number(previous)) return {text:'Sin base'}
  const n = unit === ' %' ? absolute * 100 / Math.abs(previous) : absolute
  const digits = unit ? 1 : 0
  const formatted = n.toLocaleString('es-PY', {minimumFractionDigits:digits, maximumFractionDigits:digits})
  const up = delta > 0
  return {
    text:(up ? '+' : '−') + formatted + unit, up,
    good:up !== ['cancelled_count','cash_expense','commissions_generated','expenses'].includes(key)
  }
}

function calendar(data, fields) {
  const days = new Map()
  for (let date = data.date_from; date <= data.date_to; date = shiftDate(date, 1)) {
    days.set(date, { date, ...fields })
  }
  return days
}

// Omit the detail if the underlying records have changed since the summary was read.
export function salesDetail(data, sales) {
  const days = calendar(data, {revenue:0, operating_profit:0})
  const fees = new Map()
  let delivered = 0
  for (const sale of sales) {
    const day = days.get(businessDate(sale.delivered_at))
    if (!day) continue
    delivered++
    day.revenue += Number(sale.total_collected)
    day.operating_profit += Number(sale.camaraza_net_profit)
    for (const line of sale.items || []) {
      fees.set(line.product_id, (fees.get(line.product_id) || 0) + Number(line.line_commission_total || 0))
    }
  }
  const points = [...days.values()]
  if (delivered !== Number(data.delivered_count) || sum(points,'revenue') !== Number(data.revenue) ||
    sum(points,'operating_profit') !== Number(data.operating_profit)) return null
  return {points, fees}
}

const movementLabels = {
  sale_income:'Cobro de venta', commission_payment:'Comisiones', purchase_payment:'Compras',
  expense:'Gastos', manual_expense:'Egresos manuales', manual_income:'Ingresos manuales',
  cash_adjustment:'Ajustes de caja', reversal:'Reversiones'
}
const walletLabels = {wallet_adjustment:'Ajustes de saldo',wallet_withdrawal:'Retiros de dinero'}

export function cashDetail(data, transactions) {
  const days = calendar(data, {flow:0})
  const categories = new Map()
  const movements = []
  let income = 0, expense = 0
  for (const row of transactions) {
    const day = days.get(businessDate(row.occurred_at))
    if (!day) continue
    // Match the separate income and expense exclusions in get_admin_business_report.
    const incoming = row.direction === 'income'
    if (incoming ? ['opening_balance','transfer_in'].includes(row.movement_type)
      : row.direction !== 'expense' || row.movement_type === 'transfer_out') continue
    const type = walletLabels[row.source_type] || movementLabels[row.movement_type] || (incoming ? 'Otros ingresos' : 'Otros egresos')
    const amount = Number(row.amount)
    const signed = incoming ? amount : -amount
    day.flow += signed
    if (incoming) income += amount
    else {
      expense += amount
      categories.set(type, (categories.get(type) || 0) + amount)
    }
    const account = row.account?.name || '—'
    const counterpart = row.sale_number ? saleCode(row) : type
    movements.push({
      id:row.id, date:day.date, time:row.occurred_at, signed, type, name:row.description || type,
      source:incoming ? counterpart : account, destination:incoming ? account : counterpart,
      reference:row.reference || '', order:row.sale_number ? saleCode(row) : '',
      saleId:row.sale_number ? row.source_id : null, operator:row.movement_operator
    })
  }
  if (income !== Number(data.cash_income) || expense !== Number(data.cash_expense)) return null
  const spending = Array.from(categories, ([name,amount])=>({name,amount})).sort((a,b)=>b.amount-a.amount)
  return {points:[...days.values()], movements, spending}
}

export function withRunningBalance(cash, opening, closing) {
  if (!cash || opening == null || closing == null || opening + sum(cash.movements,'signed') !== closing) return cash
  let balance = opening
  const movements = [...cash.movements].sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)).map(row=>{
    balance += row.signed
    return {...row,balance}
  })
  return {...cash,movements}
}

export function progression(points, key, cumulative) {
  let total = 0
  return points.map(point => {
    total += point[key]
    return cumulative ? total : point[key]
  })
}

export function productRows(data, detail, photos) {
  return data.products.map(row => ({
    ...row, margin:margin(row.profit, row.revenue),
    fee:detail?.fees.get(row.id) ?? (Number(row.units) ? null : 0),
    image:photos?.get(row.id)?.main_image_url, model:photos?.get(row.id)?.model
  }))
}
