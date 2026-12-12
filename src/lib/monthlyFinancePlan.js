export const monthlyCashGoal = 100_000_000

function lastDayOfMonth(month) {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number, 0)).getUTCDate()
}

export function sellingDaysLeft(month, today, schedule) {
  const last = lastDayOfMonth(month)
  if (month < today.slice(0, 7)) return 0
  const start = month === today.slice(0, 7) ? Number(today.slice(8)) : 1
  let count = 0
  for (let day = start; day <= last; day++) {
    const weekDay = new Date(month + '-' + String(day).padStart(2, '0') + 'T12:00:00Z').getUTCDay()
    if (schedule === 'all' || (weekDay !== 0 && (schedule === 'mon-sat' || weekDay !== 6))) count++
  }
  return count
}

export function commitmentStatus(row, month, today) {
  if (row.amount === 0 && !row.paid) return 'Sin presupuesto'
  if (row.pending === 0) return 'Cubierto'
  if (row.due_by) {
    const due = month + '-' + String(Math.min(row.due_by, lastDayOfMonth(month))).padStart(2, '0')
    if (due < today) return 'Vencido'
    if (due === today) return 'Vence hoy'
  }
  return row.paid > 0 ? 'Pago parcial' : 'Pendiente'
}

export function monthlyFinanceSummary(data, month, schedule = 'all') {
  const paid = new Map()
  let posted = 0
  for (const entry of data.entries) {
    const amount = Number(entry.amount)
    posted += amount
    if (entry.item_key) paid.set(entry.item_key, (paid.get(entry.item_key) || 0) + amount)
  }
  const items = data.items.map(item => {
    const amount = Number(item.amount)
    const applied = paid.get(item.item_key) || 0
    return { ...item, amount, paid: applied, pending: Math.max(0, amount - applied) }
  })
  const planned = items.reduce((total, item) => total + item.amount, 0)
  const pending = items.reduce((total, item) => total + item.pending, 0)
  const contribution = Number(data.contribution)
  const free = contribution - posted - pending
  const gap = Math.max(0, monthlyCashGoal - free)
  const reference = Number(data.orders) === 0
  const revenue = Number(reference ? data.reference_revenue : data.revenue)
  const margin = revenue > 0 ? Number(reference ? data.reference_contribution : contribution) / revenue : null
  const days = sellingDaysLeft(month, data.today, schedule)
  const remainingSales = gap === 0 ? 0 : margin > 0 ? Math.ceil(gap / margin) : null
  const dailySales = gap === 0 ? 0 : remainingSales !== null && days > 0 ? Math.ceil(remainingSales / days) : null
  return { items, planned, posted, pending, free, gap, reference, margin, days, remainingSales, dailySales }
}
