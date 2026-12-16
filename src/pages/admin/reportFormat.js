import { formatDatePy } from '../../lib/dateUtils'

const number = new Intl.NumberFormat('es-PY',{maximumFractionDigits:0})
const decimal = new Intl.NumberFormat('es-PY',{minimumFractionDigits:1,maximumFractionDigits:1})
export const count = n => n == null ? '—' : number.format(n)
export const gs = n => n == null ? '—' : count(n) + ' Gs.'
export const pct = n => n == null ? '—' : decimal.format(n) + ' %'
export const gain = n => n < 0 ? 'cr-loss' : 'cr-gain'
export const stamp = date => formatDatePy(date,{day:'numeric',month:'short'}).replace('.','')

export function range({date_from:from, date_to:to}) {
  const end = stamp(to) + ' ' + to.slice(0,4)
  if (from === to) return end
  const start = from.slice(0,7) === to.slice(0,7) ? Number(from.slice(-2)) : stamp(from)
  return start + (from.slice(0,4) === to.slice(0,4) ? '' : ' ' + from.slice(0,4)) + ' – ' + end
}
