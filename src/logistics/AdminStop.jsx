import { References } from './DispatchFields'
import { NewRoute } from './Routes'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { businessDate } from '../lib/operationDates'
import { cityLabel, code, compact, adminCanAssign, assignmentNotice, scheduleNotice, done, iso, money, range, running, clock, mapsUrl, dayLabel, suggestedHours, wa } from './model'
import { FlexibleSale } from '../components/FlexibleSale'
import { ActionButton } from './ActionButton'
import { External, MapField, Money, Scan } from './ui'
import { Label } from './Label'
import { NoteAction, Stop } from './Stop'

function Schedule({ j, b, act }) {
  const today = businessDate(b.data.now)
  const defaultDay = j.day >= today ? j.day : today
  const [start, end] = suggestedHours(defaultDay, b.data.now)
  const [f, set] = useState({
    day: defaultDay,
    start: j.departure ? clock(j.departure) : start,
    end: j.finish ? clock(j.finish) : end,
    city: cityLabel(j.city) || '',
    phone: j.phone || '',
    district: j.district || '',
    reference: j.reference || '',
    map: j.map || '',
    service: j.type === 'transportadora' ? 'shipping' : j.type,
    fee: j.fee,
    transfer: j.transfer,
    tender: j.tender ?? '',
    note: '',
  })
  const change = (k, v) => set((o) => ({ ...o, [k]: v }))
  const field = (k, label, required = true, type = 'text') => (
    <label>
      {label}
      <input type={type} required={required} value={f[k]} onChange={(e) => change(k, e.target.value)} />
    </label>
  )
  const cityKey = compact(f.city.trim().replace(/\s+/g, ' '))
  const zone = b.data.zones.find((z) => z.active && compact(z.city) === cityKey)
  const sum = Number(j.total) - Number(j.fee) + Number(f.fee)
  const shipping = f.service === 'shipping'
  const express = f.service === 'express'
  const departure = iso(f.day, f.start)
  const finish = iso(f.day, f.end)
  const warning = [
    scheduleNotice({ departure, finish }, b.data.now),
    (!f.city.trim() || !f.phone.trim() || (!shipping && (!f.map || !f.reference.trim()))) && 'Quedan datos de entrega por completar.',
    j.loaded && 'Se liberará el paquete cargado en la ruta anterior.',
  ].filter(Boolean).join(' ')
  async function submit(e) {
    e.preventDefault()
    const target = e.currentTarget.closest('details')
    if (
      await act(express && j.managed ? 'quote' : 'schedule', {
        ...f,
        departure,
        finish,
        adminOverride: true,
        transfer: shipping ? sum - Number(j.adminCollected || 0) : f.transfer || 0,
        tender: shipping ? '' : f.tender,
        map: shipping ? '' : f.map,
      })
    )
      target.open = false
  }
  return (
    <details open={!j.managed || !!j.hold || (j.type === 'express' && !j.quote)}>
      <summary>
        {!j.managed
          ? 'Completar datos de envío'
          : j.type === 'express'
            ? 'Cotizar Express'
            : !j.departure && j.type === 'delivery' ? 'Definir horario de entrega' : 'Reprogramar o corregir datos'}
      </summary>
      <form className="lg-stack" onSubmit={submit}>
        <label>
          Modalidad
          <select value={f.service} onChange={(e) => change('service', e.target.value)}>
            <option value="delivery">Delivery</option>
            <option value="express">Express</option>
            <option value="shipping">Encomienda</option>
          </select>
        </label>
        <div className="lg-two">
          {field('phone', 'WhatsApp', false, 'tel')}
          {field('city', 'Ciudad', false)}
        </div>
        {!shipping && (
          <>
            {field('district', 'Barrio', false)}
            <References required={false} value={f.reference} change={reference=>set({...f,reference})}/>
            <MapField required={false} value={f.map} onChange={(v) => change('map', v)} />
          </>
        )}
        {field('day', shipping ? 'Día del despacho' : 'Día de entrega', true, 'date')}
        <div className="lg-two">
          {field('start', 'Desde', true, 'time')}
          {field('end', 'Hasta', true, 'time')}
        </div>
        {!shipping && (
          <div className="lg-row">
            <button type="button" onClick={() => set({ ...f, start: '09:30', end: '13:00' })}>
              Mañana
            </button>
            <button type="button" onClick={() => set({ ...f, start: '14:00', end: '18:00' })}>
              Tarde
            </button>
          </div>
        )}
        {zone && !shipping && !j.credited && !j.adminCollected && (
          <button type="button" onClick={() => change('fee', zone.price)}>
            Usar tarifa {zone.zone} · {money(zone.price)}
          </button>
        )}
        <Money
          label="Envío final (Gs.)"
          required
          value={f.fee}
          disabled={j.credited || !!j.adminCollected}
          onChange={(v) => change('fee', v)}
        />
        <strong>Total {money(sum)}</strong>
        {!shipping && (
          <>
            <Money
              label="Por transferencia (Gs.)"
              disabled={j.credited || !!j.adminCollected}
              value={f.transfer}
              onChange={(v) => change('transfer', v)}
            />
            {!j.credited && !j.adminCollected && (
              <div className="lg-row">
                <button type="button" onClick={() => change('transfer', 0)}>
                  Solo efectivo
                </button>
                <button type="button" onClick={() => set({ ...f, transfer: sum, tender: '' })}>
                  Solo transferencia
                </button>
              </div>
            )}
            {sum > f.transfer && !j.adminCollected && (
              <Money
                label="Paga en efectivo con (opcional)"
                value={f.tender}
                onChange={(v) => change('tender', v)}
              />
            )}
          </>
        )}
        {express && field('note', 'Propuesta para el revendedor', false)}
        <small>
          {shipping ? 'Requiere transferencia por el total. ' : ''}Al guardar se libera la ruta anterior y hay
          que volver a confirmar la entrega.
        </small>
        <ActionButton warning={warning} disabled={!shipping && !!f.map && !mapsUrl(f.map)} className="primary">
          {express ? 'Guardar propuesta' : 'Programar envío'}
        </ActionButton>
      </form>
    </details>
  )
}
function Pack({ j, act }) {
  const [checked, set] = useState({})
  const [info, notify] = useState('')
  const complete = j.items.length && j.items.every((i) => checked[i.id] === i.qty)
  function scan(code) {
    const item = j.items.find((i) => code && [i.code, i.sku].includes(code) && (checked[i.id] || 0) < i.qty)
    if (!item) return notify('Ese código no corresponde a una unidad pendiente.')
    set({ ...checked, [item.id]: (checked[item.id] || 0) + 1 })
    notify(item.name + ' · verificado')
  }
  return (
    <section className="lg-stack lg-block">
      <h3>Control de productos</h3>
      <Scan label="Código de producto" onScan={scan} />
      {info && <small role="status">{info}</small>}
      {j.items.map((i) => (
        <label className="lg-check" key={i.id}>
          <input
            type="checkbox"
            checked={checked[i.id] === i.qty}
            onChange={(e) => set({ ...checked, [i.id]: e.target.checked ? i.qty : 0 })}
          />
          {checked[i.id] || 0} de {i.qty} · {i.name}
        </label>
      ))}
      <ActionButton
        warning={[
          !complete && 'Falta verificar algunas unidades.',
          (!j.managed || !j.accepted) && 'Falta completar el envío.',
          j.hold && 'El pedido seguirá en pausa.',
        ].filter(Boolean).join(' ')}
        className="primary"
        onClick={() => act('pack', { checked, adminOverride: true })}
      >
        Marcar como preparado
      </ActionButton>
    </section>
  )
}
export function Assignment({ j, b, act }) {
  const [created, setCreated] = useState('')
  const rows = b.data.routes.filter((r) =>
    adminCanAssign(j, r) &&
    (j.route === r.id || b.data.jobs.filter((job) => job.route === r.id).length < r.capacity),
  )
  const r = b.data.routes.find((r) => r.id === j.route)
  const selected = rows.find((row) => row.id === (created || j.route))
  const past = j.day < businessDate(b.data.now) || Date.parse(j.finish) <= Date.parse(b.data.now)
  return (
    <div className="lg-stack">
      <h3>Asignar repartidor</h3>
      {past && <small className="lg-alert amber">El turno ya pasó. Podés asignar un repartidor sin reprogramar.</small>}
      {!j.departure && <small>Al asignar el pedido se usará el horario de la ruta. También podés definir la hora por separado.</small>}
      {r && (
        <strong>
          Ruta {r.code} · {r.name} · Parada {j.position}
        </strong>
      )}
      {rows.length > 0 ? (
        <form
          className="lg-row"
          onSubmit={(e) => {
            e.preventDefault()
            const route = e.currentTarget.elements.route.value
            if (route === j.route) return b.setError('El pedido ya está asignado a esa ruta.')
            act('assign', { route, adminOverride: true }, 'Repartidor asignado').then((ok) => {
              if (ok) setCreated('')
            })
          }}
        >
          <select className="lg-grow" required name="route" aria-label="Ruta" value={selected?.id || ''} onChange={e => setCreated(e.target.value)}>
            <option value="">Elegir ruta</option>
            {rows.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.label} · {a.name} · {range(a)}
              </option>
            ))}
          </select>
          <ActionButton disabled={!selected || selected.id === j.route} warning={selected?.id !== j.route && assignmentNotice(j, selected, b.data.now)}>Asignar</ActionButton>
        </form>
      ) : (
        !r && <small>Todavía no hay rutas disponibles para esta fecha.</small>
      )}
      <NewRoute key={j.day + j.departure} b={b} day={j.day} stop={j} select={setCreated} />
      {r && (
        <form
          className="lg-row"
          onSubmit={(e) => {
            e.preventDefault()
            act('eta', { eta: iso(j.day, e.currentTarget.elements.eta.value), adminOverride: true })
          }}
        >
          <label className="lg-grow">
            Llegada estimada
            <input type="time" name="eta" required defaultValue={j.eta ? clock(j.eta) : ''} />
          </label>
          <button>Guardar hora</button>
        </form>
      )}
    </div>
  )
}
export function AdminStop({ j, b }) {
  const r = b.data.routes.find((a) => a.id === j.route)
  const local = !done(j) && !running(j)
  const prepaid = Number(j.adminCollected || 0) + (j.credited ? Number(j.transfer) : 0) >= Number(j.total)
  return (
    <Stop j={j} r={r} b={b} admin actions={
      <div className="lg-row">
        <FlexibleSale saleId={j.id} label="Editar pedido" onSaved={b.refresh} />
        {!done(j) && (
          <FlexibleSale saleId={j.id} mode="collect" defaults={{action:'deliver'}} label="Marcar entregado" className="primary" onSaved={b.refresh} />
        )}
        {((!done(j) && !prepaid) || j.state === 'delivered_pending') && (
          <FlexibleSale saleId={j.id} mode="collect" defaults={{action:done(j) ? 'collect' : 'both'}}
            label={done(j) ? 'Cobrar saldo' : 'Cobrar y entregar'} onSaved={b.refresh} />
        )}
      </div>
    }>
      {(act) => (
        <>
          {j.failed && !j.returned && !done(j) && (
            <div className="lg-stack lg-alert amber">
              <p>
                Verificá todas las unidades al recibir el paquete. El intento no descuenta comisión al
                revendedor.
              </p>
              <form
                className="lg-stack"
                onSubmit={(e) => {
                  e.preventDefault()
                  act('received')
                }}
              >
                <label className="lg-check">
                  <input required type="checkbox" />
                  Tengo el paquete completo en el local.
                </label>
                <button>Confirmar devolución al local</button>
              </form>
            </div>
          )}
          {local && (
            <>
              {j.type === 'express' && j.quote && !j.accepted && (
                <div className="lg-soft lg-stack">
                  <p>
                    {j.quote} · {money(j.fee)}
                  </p>
                  <External
                    href={wa(
                      j.phone,
                      'Hola, ' +
                        j.name +
                        '. Para el ' +
                        dayLabel(j.day) +
                        ' podemos ofrecerte una entrega Express entre las ' +
                        range(j) +
                        '. El envío cuesta ' +
                        money(j.fee) +
                        ' y el total es ' +
                        money(j.total) +
                        ' ¿Te sirve el horario y el importe?',
                    )}
                  >
                    Enviar cotización por WhatsApp
                  </External>
                  <ActionButton warning={scheduleNotice(j, b.data.now)} onClick={() => act('accept', {adminOverride:true})}>El cliente aceptó el horario y el total</ActionButton>
                </div>
              )}
              {['delivery','express'].includes(j.type) && (
                <Assignment {...{ j, b, act }} />
              )}
              {!j.packaged && <Pack {...{ j, act }} />}
              {j.packaged && <Label {...{ j, r }} />}
              {j.type === 'shipping' && j.packaged && j.credited && (
                <form
                  className="lg-stack"
                  onSubmit={(e) => {
                    e.preventDefault()
                    act('guide', Object.fromEntries(new FormData(e.currentTarget)))
                  }}
                >
                  <label>
                    Transportadora
                    <input name="carrier" required defaultValue={j.carrier} />
                  </label>
                  <label>
                    Número de guía
                    <input required name="guide" />
                  </label>
                  <label>
                    Enlace de seguimiento (opcional)
                    <input type="url" name="url" placeholder="https://" />
                  </label>
                  <button className="primary">Registrar despacho</button>
                </form>
              )}
              <Schedule key={j.updated} {...{ j, b, act }} />
              {!j.flex&&!j.loaded&&!j.credited&&!j.income&&!j.adminCollected&&(
                <details><summary>Cancelar pedido</summary>
                  <form className="lg-stack" onSubmit={e=>{e.preventDefault();const fields=new FormData(e.currentTarget)
                   if(fields.get('number').trim().toUpperCase()!==code(j.number))return b.setError('El número de pedido no coincide.')
                   if(window.confirm('¿Cancelar '+code(j.number)+' y liberar sus reservas?'))act('cancel',{note:fields.get('why')})}}>
                  <label>Escribí {code(j.number)} para confirmar<input name="number" required/></label>
                  <label>Motivo<input name="why" required maxLength={300} placeholder="Ej. Prueba antigua"/></label>
                  <button>Cancelar pedido y liberar reservas</button></form></details>
              )}
              {!j.flex && j.credited && j.hold && (
                <NoteAction
                  title="Registrar reintegro y cancelar"
                  act={act}
                  action="refund"
                  description={'Ya devolví ' + money(j.transfer) + ' al cliente y comprobé el reintegro.'}
                />
              )}
            </>
          )}
          <Link className="lg-btn" to={'/admin/ventas/' + j.id}>
            Ver venta original
          </Link>
        </>
      )}
    </Stop>
  )
}
