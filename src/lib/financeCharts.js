import { businessDate, shiftDate } from './operationDates.js'

export const shareOf = (value, total) => total > 0 ? Math.max(0, Math.min(1, value / total)) : 0

export function monthlyTrend(rows, month, today) {
  const first = month + '-01'
  const next = new Date(first + 'T12:00:00Z')
  next.setUTCMonth(next.getUTCMonth() + 1)
  const last = shiftDate(next.toISOString().slice(0, 10), -1)
  const days = new Map()
  for (const row of rows) {
    const day = businessDate(row.delivered_at)
    if (day < first || day > last || day > today) continue
    const sum = days.get(day) || { sales: 0, profit: 0 }
    sum.sales += Number(row.total_collected)
    sum.profit += Number(row.camaraza_net_profit)
    days.set(day, sum)
  }
  let sales = 0
  let profit = 0
  const points = []
  for (let day = first; day <= today && day <= last; day = shiftDate(day, 1)) {
    sales += days.get(day)?.sales || 0
    profit += days.get(day)?.profit || 0
    points.push({ day, sales, profit })
  }
  return { points, last }
}

export function movementFlow(rows, from, to) {
  const daily = new Map()
  let income = 0
  let expense = 0
  for (const row of rows) {
    if (row.transfer_id || row.source_type==='wallet_adjustment' || ['opening_balance','transfer_in','transfer_out'].includes(row.movement_type)) continue
    const day = row.business_day || businessDate(row.occurred_at)
    const amount = Number(row.amount)
    const values = daily.get(day) || { income: 0, expense: 0 }
    if (row.direction === 'income') { values.income += amount; income += amount }
    else if (row.direction === 'expense') { values.expense += amount; expense += amount }
    daily.set(day, values)
  }
  if (!daily.size) return { income, expense, bins: [] }
  const dates = [...daily.keys()].sort()
  const start = from || dates[0]
  const end = to || dates.at(-1)
  const dayMs = 86400000
  const dayCount = Math.round((Date.parse(end) - Date.parse(start)) / dayMs) + 1
  const width = Math.max(1, Math.ceil(dayCount / 14))
  const bins = Array.from({length:Math.ceil(dayCount / width)}, (_, i) => ({
    from: shiftDate(start,i * width), to: shiftDate(start,Math.min((i + 1) * width,dayCount) - 1),
    income: 0, expense: 0
  }))
  for (const [day, values] of daily) {
    const i = Math.floor((Date.parse(day) - Date.parse(start)) / dayMs / width)
    if (bins[i]) { bins[i].income += values.income; bins[i].expense += values.expense }
  }
  return { income, expense, bins }
}
