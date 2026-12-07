const pyTimeZone = 'America/Asuncion'
const dayMs = 24 * 60 * 60 * 1000

function getParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: pyTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)

  return {
    year: Number(parts.find((part) => part.type === 'year')?.value),
    month: Number(parts.find((part) => part.type === 'month')?.value),
    day: Number(parts.find((part) => part.type === 'day')?.value)
  }
}

function paraguayMidnightUtc(date) {
  const { year, month, day } = getParts(date)
  return new Date(Date.UTC(year, month - 1, day, 3, 0, 0, 0))
}

export function getCurrentCommissionPeriod(now = new Date()) {
  const todayStart = paraguayMidnightUtc(now)
  const day = todayStart.getUTCDay()
  const daysSinceMonday = day === 0 ? 6 : day - 1
  const start = new Date(todayStart)
  start.setUTCDate(start.getUTCDate() - daysSinceMonday)

  const days = start >= new Date('2026-12-07T03:00:00Z') ? 7 : 6
  const endExclusive = new Date(start.getTime() + days * dayMs)

  return { start, endExclusive }
}

export function formatDatePy(value, options = { dateStyle: 'short' }) {
  if (!value) return '-'
  const dateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  const date = dateOnly
    ? new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)), 12))
    : new Date(value)
  return new Intl.DateTimeFormat('es-PY', { timeZone: pyTimeZone, ...options }).format(date)
}

export function formatDateTimePy(value) {
  return formatDatePy(value, { dateStyle: 'short', timeStyle: 'short' })
}

export function toDateInputValue(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10)
}
