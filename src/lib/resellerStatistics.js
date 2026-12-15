import { matchesWords } from './recordSearch.js'
import { shiftDate } from './operationDates.js'

export const periods = {
  week: 'Esta semana', lastWeek: 'Semana pasada', today: 'Hoy',
  month: 'Este mes', lastMonth: 'Mes pasado', history: 'Histórico'
}

const shortDate = new Intl.DateTimeFormat('es-PY',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'})
const rangeFormat = new Intl.DateTimeFormat('es-PY',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})

export function resellerPeriodLabel({first,last}, period) {
  // The report starts on Monday in Asunción and stops at today. Only the label spans the full week.
  if (period==='week' || period==='lastWeek') {
    const sunday = shiftDate(first,6)
    return 'Lunes '+shortDate.format(new Date(first))+' al domingo '+shortDate.format(new Date(sunday))
  }
  return rangeFormat.formatRange(new Date(first),new Date(last))
}

export const headers = {
  name: 'Revendedor', orders: 'Pedidos', units: 'Unidades', gross: 'Venta bruta',
  net: 'Neto Camaraza', earned: 'Comisión'
}

const amounts = ['orders', 'units', 'gross', 'cost', 'shipping', 'net', 'earned']

export function resellerSummary(rows) {
  const summary = { accounts: 0, withSales: 0, inactive: 0 }
  for (const key of amounts) summary[key] = 0
  for (const row of rows) {
    if (row.registered) {
      summary.accounts++
      if (row.orders > 0) summary.withSales++
      if (!row.is_active) summary.inactive++
    }
    for (const key of amounts) summary[key] += Number(row[key])
  }
  return summary
}

export function visibleSellers(rows, query, group, sort, ascending) {
  const byName = (a,b) => (a.full_name || '').localeCompare(b.full_name || '', 'es')
  return rows.filter(row => {
    if (group === 'sales' && !(row.orders > 0)) return false
    if (group === 'none' && (row.orders > 0 || !row.registered)) return false
    return matchesWords([row.full_name, row.reseller_code, row.email, row.phone, row.city].join(' '), query)
  }).sort((a,b) => {
    const result = sort === 'name' ? byName(a,b) : a[sort] - b[sort]
    return (ascending ? result : -result) || byName(a,b)
  })
}

// The RPC already supplies business dates and bucket indexes in Asunción time.
// Work in UTC on those date-only values so the browser's time zone cannot shift them.
export function salesTrend({first, last, trend}, period) {
  const start = new Date(first)
  const end = new Date(last)
  const monthly = period === 'history'
  const hourly = !monthly && first === last
  const length = monthly
    ? 12 * (end.getUTCFullYear() - start.getUTCFullYear()) + end.getUTCMonth() - start.getUTCMonth() + 1
    : hourly ? 24 : (end - start) / 86400000 + 1
  const fmt = new Intl.DateTimeFormat('es-PY', monthly
    ? { month:'short', year:'numeric', timeZone:'UTC' }
    : { day:'numeric', month:'short', timeZone:'UTC' })
  return Array.from({length}, (_, i) => {
    const date = new Date(start)
    if (monthly) date.setUTCMonth(start.getUTCMonth() + i, 1)
    else date.setUTCDate(start.getUTCDate() + i)
    return { label: hourly ? String(i).padStart(2,'0') + ':00' : fmt.format(date), total: Number(trend[i] ?? 0) }
  })
}
