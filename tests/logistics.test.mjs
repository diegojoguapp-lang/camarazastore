import assert from 'node:assert/strict'
import test from 'node:test'
import {
  adminCanAssign,
  arrivalMessage,
  assignmentNotice,
  atLeast,
  cashDue,
  code,
  compatible,
  contactState,
  coordinates,
  deliverySlotAvailable,
  done,
  iso,
  mapLegs,
  mapsUrl,
  message,
  nearest,
  range,
  reconcile,
  suggestedHours,
  staffDeliveryCharge,
  status,
  wa,
} from '../src/logistics/model.js'

const day = '2026-12-21'
const at = (t) => iso(day, t)
const route = { id: 'r', departure: at('14:00'), finish: at('18:00'), funds: 100000, budget: 20000 }
const job = {
  day,
  number: 248,
  managed: true,
  accepted: true,
  city: 'luque',
  name: 'Ana',
  type: 'delivery',
  departure: at('14:00'),
  finish: at('18:00'),
  transfer: 50000,
  total: 170000,
  map: 'https://maps.app.goo.gl/ejemplo',
}

test('Administración puede asignar fuera de hora con aviso, sin tocar rutas cerradas ni pedidos finalizados', () => {
  const expired = { ...job, departure: at('09:00'), finish: at('13:00') }
  assert.equal(compatible(expired, route, at('17:00')), false)
  assert.equal(adminCanAssign(expired, route), true)
  assert.match(assignmentNotice(expired, route, at('17:00')), /horario del pedido ya pasó/)
  assert.equal(assignmentNotice(job, route, at('11:00')), '')
  assert.equal(adminCanAssign(job, { ...route, closed: at('17:00') }), false)
  assert.equal(adminCanAssign(job, { ...route, started: at('14:02') }), false)
  assert.equal(adminCanAssign({ ...job, day: '2026-12-20' }, route), false)
  for (const state of ['delivered_paid', 'delivered_pending', 'cancelled', 'returned']) {
    assert.equal(done({ state }), true)
    assert.equal(adminCanAssign({ ...job, state }, route), false)
  }
})

test('Un pago local y una transferencia se descuentan una sola vez del efectivo de reparto', () => {
  const paid = { ...job, credited: true, adminCollected: 30000, state: 'delivered_paid' }
  const pending = { ...job, transfer: 0, state: 'delivered_pending' }
  assert.equal(cashDue(paid), 90000)
  assert.equal(reconcile(route, [paid, pending]).expected, 170000)
  assert.equal(reconcile(route, [paid, pending]).pending, 0)
  assert.deepEqual(status(pending, route, at('16:00')), ['amber', 'Entregado · Falta cobrar'])
  const local = { ...job, items: [], transfer: 0, adminCollected: job.total, tender: 200000 }
  assert.match(arrivalMessage(local), /ya está pagado/)
  assert.equal(cashDue(local), 0)
  assert.equal(reconcile(route, [local]).change, 0)
  assert.equal(reconcile(route, [{ ...local, state: 'delivered_paid' }]).expected, 80000)
})

test('Hoy se puede guardar sin franja aunque ambos turnos estén cerrados o completos', () => {
  const zone = { days: { [day]: { am: 0, pm: 0 } } }
  assert.equal(deliverySlotAvailable(zone, day, '', at('23:59')), true)
  assert.equal(deliverySlotAvailable(zone, day, 'am', at('07:20')), false)
  assert.equal(deliverySlotAvailable({}, day, 'pm', at('12:31')), false)
  assert.equal(deliverySlotAvailable({}, day, 'pm', at('12:30')), true)
  assert.equal(deliverySlotAvailable(null, day, '', at('16:00')), false)
  assert.equal(deliverySlotAvailable(zone, day, 'otro', at('07:20')), false)
  assert.deepEqual(suggestedHours(day, at('16:58')), ['18:15', '21:15'])
  assert.deepEqual(suggestedHours(day, at('23:00')), ['', ''])
})

test('Una entrega pendiente toma una ruta de su día sin prometer una hora al cliente antes de asignar', () => {
  const later = { ...job, departure: null, finish: null, items: [] }
  assert.equal(range(later), 'Horario por coordinar')
  assert.equal(contactState(later, null, at('12:20'))[1], 'Horario por coordinar')
  assert.equal(compatible(later, route, at('13:00')), true)
  assert.equal(compatible(later, route, at('13:01')), false)
  assert.equal(compatible({ ...later, day: '2026-12-22' }, route, at('13:00')), false)
  assert.equal(compatible({ ...later, type: 'express' }, route, at('13:00')), false)
  assert.match(message(later), /En qué horario/)
  assert.match(arrivalMessage(later), /En qué horario/)
  assert.doesNotMatch(arrivalMessage(later), /14:00|18:00|undefined/)
})

test('La hora del aviso se calcula sobre la salida del repartidor, incluso con un turno distinto', () => {
  assert.equal(atLeast(day, '14:00', at('12:30')), true)
  assert.equal(atLeast(day, '14:00', at('12:31')), false)
  assert.equal(contactState(job, route, at('10:00'))[0], 'gray')
  assert.equal(contactState(job, route, at('13:00'))[0], 'amber')
  assert.equal(contactState(job, route, at('13:01'))[0], 'red')
  const sent = { ...job, sent: at('12:34') }
  assert.equal(contactState(sent, route, at('13:10'))[0], 'amber')
  assert.equal(contactState(sent, route, at('13:50'))[0], 'red')
  assert.equal(contactState({ ...sent, confirmed: at('13:51') }, route, at('13:52'))[0], 'green')
  assert.equal(compatible({ ...job, departure: at('15:00') }, route, at('13:01')), false)
  assert.equal(compatible(sent, route, at('13:30')), true)
  assert.equal(compatible({ ...sent, hold: true }, route, at('13:30')), false)
  assert.equal(compatible({ ...sent, type: 'express', accepted: false }, route, at('13:30')), false)
  assert.equal(compatible({ ...job, type: 'shipping' }, route, at('12:00')), false)
})

test('La coordinación omite ganancias, datos internos y otros destinatarios', () => {
  const text = message({ ...job, gain: 34999, seller: 'Vendedor privado' })
  assert.equal(code(248), 'PED-000248')
  assert.ok(text.includes('PED-000248') && text.includes('120.000') && text.includes('50.000'))
  assert.doesNotMatch(text, /34.999|Vendedor privado/)
  assert.equal(wa('0981 000 000', 'Ana & José'), 'https://wa.me/595981000000?text=Ana%20%26%20Jos%C3%A9')
})

test('Maps usa el pin y descarta el centro de la vista, dominios parecidos y coordenadas inválidas', () => {
  assert.deepEqual(
    coordinates('https://www.google.com/maps/place/a/@-25,-57,10z/data=!3d-25.31!4d-57.5'),
    [-25.31, -57.5],
  )
  assert.equal(coordinates('https://www.google.com/maps/@-25.3,-57,10z'), null)
  assert.equal(coordinates('https://www.google.com/maps?q=-100,-57'), null)
  assert.equal(mapsUrl('https://maps.app.goo.gl.invalid/abc'), '')
  assert.equal(mapsUrl('javascript:alert(1)'), '')
  assert.equal(mapsUrl(job.map), job.map)
  assert.equal(nearest([job]), null)
  assert.deepEqual(mapLegs([job]), [])
  const points = [1, 2, 3, 4, 5].map((i) => ({ map: 'https://www.google.com/maps?q=-25.34%2C-57.5' + i }))
  const legs = mapLegs(points)
  assert.equal(legs.length, 2)
  assert.equal(
    new URL(legs[0].href).searchParams.get('destination'),
    new URL(legs[1].href).searchParams.get('origin'),
  )
  assert.equal(nearest(points)[0], points[1])
})

test('La rendición solo suma el efectivo cobrado, incluso con pagos mixtos y paquetes fallidos', () => {
  const paid = { ...job, state: 'delivered_paid', credited: true }
  const rows = [
    paid,
    { ...paid, total: 50000 },
    { ...job, failed: true, tender: null },
    { ...job, transfer: 0, tender: 200000 },
  ]
  assert.deepEqual(reconcile(route, rows), {
    paid: 2,
    cash: 120000,
    bank: 100000,
    expected: 200000,
    pending: 2,
    change: 30000,
  })
})

test('El costo de envío sigue la ciudad salvo que el operador ingrese un valor, incluso cero', () => {
  const zone = { price: '25000.00' }
  assert.equal(staffDeliveryCharge(zone, null).amount, 25000)
  assert.equal(staffDeliveryCharge(zone, 25000).changed, false)
  for (const value of [0, 15000, 36000, 99999999]) {
    const charge = staffDeliveryCharge(zone, value)
    assert.equal(charge.amount, value)
    assert.equal(charge.changed, true)
    assert.equal(charge.valid, true)
  }
  assert.equal(zone.price, '25000.00')
  assert.equal(staffDeliveryCharge({ price: 18000 }, null).amount, 18000)
  for (const value of ['', -1, 100000000, 1.5, 'no']) {
    assert.equal(staffDeliveryCharge(zone, value).valid, false)
  }
  assert.equal(staffDeliveryCharge(null, 0).valid, false)
})

test('Aviso al llegar con varios artículos y solo el pago que corresponde',()=>{
 const j={...job,recipient:'Rosa',driverName:'Mario',state:'out_for_delivery',fee:20000,total:200000,items:[{name:'Auto',qty:2,price:70000},{name:'Dron',qty:1,price:40000}],note:'privado',gain:42000}
 const text=arrivalMessage({...j,transfer:0})
 assert.match(text,/Rosa.*Mario/)
 assert.match(text,/2 × Auto — 140\.000/)
 assert.match(text,/1 × Dron — 40\.000/)
 assert.match(text,/200\.000 Gs. en efectivo/)
 assert.doesNotMatch(text,/transferencia|privado|42\.000|comisión|base|cerca de tu zona/i)
 const pending=arrivalMessage({...j,transfer:200000})
 assert.match(pending,/pendientes de confirmar/)
 assert.doesNotMatch(pending,/efectivo|ya está pagado/)
 const verified=arrivalMessage({...j,transfer:200000,credited:true})
 assert.match(verified,/No tenés que abonar/)
 assert.doesNotMatch(verified,/por verificar|en efectivo/)
 const mixed=arrivalMessage({...j,transfer:80000,credited:true})
 assert.match(mixed,/acreditada de 80\.000/)
 assert.match(mixed,/120\.000 Gs. en efectivo/)
 const later=arrivalMessage({...j,state:'confirmed'})
 assert.match(later,/21\/12\/2026 de 14:00 a 18:00/)
 assert.doesNotMatch(later,/enseguida|en camino/)
})
test('Rendición neta, sin repetir envío, transferencia ni vuelto',()=>{
 const payment={...job,fee:20000,total:200000,transfer:80000,credited:true,tender:150000,state:'delivered_paid'}
 const r=reconcile({...route,budget:10000},[payment,{...job,failed:true,credited:false}])
 assert.equal(r.expected,210000)
 assert.equal(r.cash,120000)
 assert.equal(r.bank,80000)
})
