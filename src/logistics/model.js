import { businessDate, customerWhatsApp } from '../lib/operationDates.js'

export const code = (n) => 'PED-' + String(n).padStart(6, '0')
export const dayLabel = (day) => (day ? day.slice(0, 10).split('-').reverse().join('/') : 'Sin fecha')
export const money = (n) => Number(n || 0).toLocaleString('es-PY') + ' Gs.'
// null follows the city's rate. A deliberate zero is free delivery for this sale.
export function staffDeliveryCharge(zone, override) {
  const rate = Number(zone?.price ?? 0)
  const value = override ?? rate
  const amount = Number(value)
  const valid = Boolean(zone) && value !== '' && Number.isSafeInteger(amount) && amount >= 0 && amount <= 99999999
  return { rate, value, valid, amount: valid ? amount : rate, changed: valid && amount !== rate }
}
export const iso = (day, time) => (day && time ? day + 'T' + time + ':00-03:00' : null)
export const clock = (t) =>
  t
    ? new Date(t).toLocaleTimeString('es-PY', {
        timeZone: 'America/Asuncion',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
    : '—'
export const range = (j) => (j.departure ? clock(j.departure) + ' a ' + clock(j.finish) : 'Horario por coordinar')
export const service = {
  delivery: 'Delivery',
  express: 'Express',
  shipping: 'Encomienda',
  transportadora: 'Encomienda',
  pickup: 'Retiro',
}
export const delivered = (j) => ['delivered_paid', 'delivered_pending'].includes(j.state)
export const done = (j) => delivered(j) || ['cancelled', 'returned'].includes(j.state)
export const running = (j) => j.state === 'out_for_delivery'
export const cashDue = (j) => Math.max(0, Number(j.total) - Number(j.transfer || 0) - Number(j.adminCollected || 0))
export const byRoute = (jobs, r) => jobs.filter((j) => j.route === r.id).sort((a, b) => a.position - b.position)
export const last = (j, kind) => j.history?.filter((h) => h.kind === kind).at(-1)
export const needsBank = (j) => !done(j) && j.transfer > 0 && !j.credited
export const total = (rows, value) => rows.reduce((n, row) => n + Number(value(row) || 0), 0)
export const compact = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
export const cityLabel = (s) => s?.replace(/(^| )\p{L}/gu, (x) => x.toUpperCase())
export const slotTimes = { am: ['09:30', '13:00'], pm: ['14:00', '18:00'] }
export function atLeast(day, time, now, minutes = 90) {
  return Date.parse(iso(day, time)) - Date.parse(now) >= minutes * 60000
}
// La fecha se puede guardar sola. Los cupos y el aviso se aplican al fijar la hora.
export function deliverySlotAvailable(zone, day, slot, now) {
  if (!zone || !day) return false
  if (!slot) return true
  return (slot === 'am' || slot === 'pm') && zone.days?.[day]?.[slot] !== 0 &&
    atLeast(day, slotTimes[slot][0], now, slot === 'am' ? 60 : 90)
}

export function suggestedHours(day, now) {
  // Solo para el formulario de planificación. Nunca se guardan automáticamente.
  const start = Math.max(Date.parse(iso(day, '09:30')), Math.ceil((Date.parse(now) + 75 * 60000) / 900000) * 900000)
  const end = Math.min(start + 3 * 3600000, Date.parse(iso(day, '23:59')))
  return start < end ? [clock(start), clock(end)] : ['', '']
}

export function contactState(j, r, now) {
  if (j.hold) return ['red', 'Reprogramar']
  if (j.confirmed) return ['green', 'Cliente confirmado']
  if (j.type === 'express' && !j.accepted) return ['amber', j.quote ? 'Esperando aceptación' : 'Cotizar envío']
  if (!j.managed) return ['gray', 'Faltan datos']
  const start = r?.departure || j.departure
  if (!start && j.type === 'delivery') return ['gray', 'Horario por coordinar']
  const minutes = start && j.type !== 'shipping' ? (Date.parse(start) - Date.parse(now)) / 60000 : Infinity
  if (!j.sent && minutes < 60) return ['red', 'Aviso fuera de plazo']
  if (j.sent && minutes <= 15) return ['red', 'Llamar ahora']
  if (j.sent) return ['amber', 'Esperando respuesta']
  return minutes <= 90 ? ['amber', 'Avisar ahora'] : ['gray', 'Por coordinar']
}
export function status(j, r, now) {
  if (j.state === 'delivered_pending') return ['amber', 'Entregado · Falta cobrar']
  if (done(j))
    return j.state === 'delivered_paid'
      ? ['green', 'Entregado y cobrado']
      : ['gray', j.state === 'cancelled' ? 'Cancelado' : 'Devuelto']
  if (j.failed && !j.returned) return ['red', 'Volver al local']
  if (running(j))
    return j.eta && Date.parse(j.eta) < Date.parse(now)
      ? ['red', 'Con demora']
      : ['green', j.guide ? 'Despachado' : 'En camino']
  if (j.loaded) return ['green', 'Cargado']
  if (j.packaged) return ['green', 'Preparado']
  return contactState(j, r, now)
}
export function reconcile(r, jobs) {
  const paid = jobs.filter((j) => j.state === 'delivered_paid')
  const cash = total(paid, cashDue)
  const bank = total(
    jobs.filter((j) => j.credited),
    (j) => j.transfer,
  )
  return {
    paid: paid.length,
    cash,
    bank,
    expected: Number(r.funds) + cash - Number(r.budget),
    pending: jobs.filter((j) => !done(j)).length,
    change: total(
      jobs.filter((j) => !done(j)),
      (j) => cashDue(j) > 0 ? Math.max(0, j.tender - cashDue(j)) : 0,
    ),
  }
}
export function compatible(j, r, now) {
  return (
    !r.closed &&
    !r.started &&
    !j.hold &&
    j.accepted &&
    !j.loaded &&
    !running(j) &&
    !done(j) &&
    j.type !== 'shipping' &&
    businessDate(r.departure) === j.day &&
    Date.parse(r.finish) > Date.parse(r.departure) &&
    Date.parse(r.finish) > Date.parse(now) &&
    ((!j.departure && !j.finish && j.type === 'delivery' && !j.sent && !j.confirmed) ||
      (Date.parse(r.departure) < Date.parse(j.finish) && Date.parse(j.departure) < Date.parse(r.finish))) &&
    Date.parse(r.departure) - Date.parse(j.sent || now) >= 3600000
  )
}

// El administrador puede registrar una salida a destiempo. El repartidor sigue
// usando las validaciones normales y nunca se altera una ruta cerrada.
export function adminCanAssign(j, r) {
  return !r.closed && !r.started && !running(j) && !done(j) &&
    ['delivery', 'express'].includes(j.type) && businessDate(r.departure) === j.day &&
    Date.parse(r.finish) > Date.parse(r.departure)
}

export function scheduleNotice(r, now) {
  if (Date.parse(r.finish) <= Date.parse(now)) return 'El turno ya pasó.'
  if (Date.parse(r.departure) - Date.parse(now) < 3600000) return 'Ya pasó el plazo de aviso al cliente.'
  return ''
}

export function assignmentNotice(j, r, now) {
  if (!r) return ''
  return [
    scheduleNotice(r, j.sent || now) || (Date.parse(r.finish) <= Date.parse(now) ? 'La ruta ya venció.' : ''),
    Date.parse(j.finish) <= Date.parse(now) ? 'El horario del pedido ya pasó.' :
      Date.parse(r.departure) >= Date.parse(j.finish) || Date.parse(r.finish) <= Date.parse(j.departure)
        ? 'La ruta queda fuera del horario acordado.' : '',
    !j.managed ? 'Falta completar el envío.' : !j.accepted ? 'El envío todavía no fue aceptado.' : '',
    j.hold && 'Se levantará la pausa.',
    j.loaded && 'Habrá que verificar de nuevo el paquete.',
  ].filter(Boolean).join(' ')
}
export function wa(phone, msg) {
  const digits = String(phone || '').replace(/\D/g, '')
  const link = customerWhatsApp(phone) || (/^[1-9]\d{7,14}$/.test(digits) ? 'https://wa.me/' + digits : null)
  return link && link + '?text=' + encodeURIComponent(msg)
}
export function message(j) {
  const when =
    j.type === 'shipping'
      ? 'el despacho por encomienda del ' + dayLabel(j.day)
      : 'la entrega del ' + dayLabel(j.day) + (j.departure ? ' entre las ' + range(j) : '') + (j.city ? ' en ' + cityLabel(j.city) : '')
  const due = cashDue(j)
  return (
    '¡Hola, ' +
    (j.recipient || j.name || '') +
    '! Somos de Camaraza Store. Queremos confirmar ' +
    when +
    ' para tu pedido ' +
    code(j.number) +
    '.\nTotal ' +
    money(j.total) +
    '. ' +
    (j.adminCollected > 0 ? 'Ya abonaste al local ' + money(j.adminCollected) + '. ' : '') +
    (due ? 'En efectivo ' + money(due) + '. ' : '') +
    (j.transfer
      ? 'Transferencia ' + money(j.transfer) + (j.credited ? ' acreditada. ' : ', a verificar. ')
      : '') +
    (j.type === 'shipping'
      ? '¿Nos confirmás los datos para enviar?'
      : (j.departure ? '¿Podés recibir en ese horario?' : '¿En qué horario podrías recibir?') +
        (j.map ? ' ¿Es correcta esta ubicación?\n' + j.map : ' ¿Nos enviás tu ubicación?'))
  )
}

export function mapsUrl(s) {
  const link = String(s || '').trim()
  if (
    !/^https?:\/\/(maps\.app\.goo\.gl\/|goo\.gl\/maps\/|((www\.)?google\.com(\.py)?\/maps([/?])|maps\.google\.com(\.py)?\/))\S+$/i.test(
      link,
    ) ||
    link.length > 3000
  )
    return ''
  return link
}
export function coordinates(s) {
  if (!mapsUrl(s)) return null
  let link
  try {
    link = decodeURIComponent(s)
  } catch {
    return null
  }
  // @ is the viewport center, often hundreds of meters away from the pin.
  const m =
    link.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/) ||
    link.match(/(?:[?&](?:q|query|destination)=|\/place\/)(-?[\d.]+),\s*(-?[\d.]+)/)
  if (!m || !(Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180)) return null
  return [+m[1], +m[2]]
}
export const origin = [-25.3430061, -57.5174325]
export function nearest(jobs) {
  let point = origin
  const rows = jobs.map((j) => ({ j, p: coordinates(j.map) }))
  if (rows.some((row) => !row.p)) return null
  const distance = (p) =>
    (point[0] - p[0]) ** 2 + ((point[1] - p[1]) * Math.cos((point[0] * Math.PI) / 180)) ** 2
  const ordered = []
  while (rows.length) {
    rows.sort((a, b) => distance(a.p) - distance(b.p))
    const row = rows.shift()
    ordered.push(row.j)
    point = row.p
  }
  return ordered
}
export function mapLegs(jobs) {
  const stops = jobs.map((j) => coordinates(j.map))
  if (stops.some((p) => !p)) return []
  // At most three intermediate stops for mobile browsers. End at the last client.
  const legs = []
  for (let i = 0; i < stops.length; i += 4) {
    const points = stops.slice(i, i + 4)
    const params = new URLSearchParams({
      api: '1',
      travelmode: 'driving',
      origin: (stops[i - 1] || origin).join(','),
      destination: points.pop().join(','),
    })
    if (points.length) params.set('waypoints', points.map((p) => p.join(',')).join('|'))
    legs.push({
      label: 'Ver recorrido ' + (i + 1) + '–' + Math.min(i + 4, stops.length),
      href: 'https://www.google.com/maps/dir/?' + params,
    })
  }
  return legs
}

export function arrivalMessage(j){
 const cash=cashDue(j)
 const payment=[]
 if(j.state==='delivered_paid'||(!cash&&!needsBank(j)&&(j.credited||j.adminCollected>0)))payment.push('Tu pedido ya está pagado. No tenés que abonar nada al recibir.')
 else {
   if(j.adminCollected>0)payment.push('Ya abonaste al local '+money(j.adminCollected)+'.')
   if(j.transfer>0)payment.push(j.credited?'Transferencia acreditada de '+money(j.transfer):'El pago es por transferencia de '+money(j.transfer)+' Estamos pendientes de confirmar la acreditación.')
   if(cash)payment.push('Abonás '+money(cash)+' en efectivo al recibir.')
 }
 return ['¡Buenas, '+(j.recipient||j.name)+'! Soy '+(j.driverName||'parte del equipo')+', del delivery de Camaraza Store. Te escribo por tu pedido '+code(j.number)+'.',
 ...j.items.map(i=>i.qty+' × '+i.name+' — '+money(i.qty*i.price)),
 'Envío '+money(j.fee),'Total '+money(j.total), ...payment,
 running(j)?'Estoy en camino. ¿Me confirmás si puedo pasar enseguida por tu ubicación, por favor?':
 !j.departure?'Estamos coordinando las entregas del '+dayLabel(j.day)+'. ¿En qué horario podrías recibir? ¿Me confirmás la ubicación?':
 'Tenemos previsto el '+dayLabel(j.day)+' de '+range(j)+'. ¿Podés confirmar el horario y la ubicación?',
 mapsUrl(j.map)].filter(Boolean).join('\n')
}
