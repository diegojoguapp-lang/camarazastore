import {businessDate} from '../lib/operationDates'
import { useState } from 'react'
import { Phone, MapPin, MessageCircle, CheckCircle2 } from 'lucide-react'
import { contactLink } from '../lib/resellerContact'
import {
  arrivalMessage, cashDue,
  cityLabel,
  clock,
  code,
  contactState,
  dayLabel,
  done,
  last,
  mapsUrl,
  message,
  money,
  needsBank,
  range,
  running,
  service,
  wa,
} from './model'
import { Contents, External, History, Money, Scan } from './ui'

import { ActionButton } from './ActionButton'

// El control de horario sigue vigente para el repartidor.
export function Contact({ j, r, b, act, admin = false }) {
  const [open, setOpen] = useState(false)
  const [via, setVia] = useState('WhatsApp')
  const [tone, label] = contactState(j, r, b.data.now)
  const time = r?.departure || j.departure
  const limit = j.type !== 'shipping' && time && new Date(Date.parse(time) - 3600000)
  const late = !!limit && limit.getTime() < Date.parse(b.data.now)
  const person = j.operator||last(j, 'confirm')?.name
  const phone=j.recipientPhone||j.phone
  return (
    <div className="lg-stack">
      <div className="lg-contacts">
        <a className="lg-btn" href={phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : undefined}>
          <Phone size={20} />
          Llamar por normal
        </a>
        <External
          href={wa(phone,arrivalMessage(j))}
        >
          <MessageCircle size={20} />
          Escribir por WhatsApp
        </External>
        {j.type !== 'shipping' && (
          <External href={mapsUrl(j.map)}>
            <MapPin size={20} />
            Ver ubicación
          </External>
        )}
      </div>
      {j.managed && !j.hold && j.accepted && !done(j) && (
        <>
          <button className={'lg-contact ' + tone} aria-expanded={open} onClick={() => setOpen(!open)}>
            {j.confirmed && <CheckCircle2 size={19} />}{' '}
            {j.confirmed ? 'Coordinado con el cliente' : 'Coordinar con el cliente'}
            <span>{j.confirmed ? clock(j.confirmed) : label}</span>
          </button>
          {open && (
            <div className="lg-stack lg-block">
              {!time && j.type === 'delivery' ? (
                <p>Asigná una ruta o definí la hora de entrega antes de registrar el aviso. Podés consultar la disponibilidad del cliente por WhatsApp.</p>
              ) : j.confirmed ? (
                <p>
                  Confirmado por {j.via} a las {clock(j.confirmed)}
                  {person ? ' · ' + person : ''}
                </p>
              ) : (
                <>
                  {!j.sent ? (
                    <>
                      <p>
                        {limit
                          ? 'Avisá como mínimo una hora antes de salir. Límite ' +
                            dayLabel(j.day) +
                            ' a las ' +
                            clock(limit) +
                            '.'
                          : 'Verificá con el cliente los datos de la encomienda.'}
                      </p>
                      <div className="lg-message">{message(j)}</div>
                      <External href={wa(phone, message(j))}>Escribir por WhatsApp para coordinar</External>
                      <small>Después de enviar el mensaje, volvé acá para registrarlo.</small>
                      <ActionButton
                        warning={admin && late && 'El aviso está fuera de plazo. Podés registrar el mensaje ya enviado.'}
                        disabled={!admin && (!wa(phone, '') || late)}
                        className="primary"
                        onClick={() => act('sent', { adminOverride: admin })}
                      >
                        Ya envié el mensaje
                      </ActionButton>
                      {!admin && tone === 'red' && <p className="lg-alert red">Pedí otro turno antes de salir.</p>}
                    </>
                  ) : (
                    <>
                      <p>Aviso enviado a las {clock(j.sent)}. Esperá la respuesta del cliente.</p>
                      <label>
                        ¿Cómo confirmó?
                        <select value={via} onChange={(e) => setVia(e.target.value)}>
                          <option>WhatsApp</option>
                          <option>Llamada</option>
                        </select>
                      </label>
                      <ActionButton warning={admin && Date.parse(j.finish) <= Date.parse(b.data.now) && 'El horario ya pasó.'} className="primary" onClick={() => act('confirm', { via, adminOverride: admin })}>
                        Confirmar que el cliente puede recibir
                      </ActionButton>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
      {j.managed && !done(j) && !j.hold && (
        <details>
          <summary>Registrar llamada o novedad</summary>
          <div className="lg-row">
            <button onClick={() => act('call')}>Hice una llamada</button>
            {running(j) && !last(j, 'arrive') && (
              <button onClick={() => act('arrive')}>Llegué al destino</button>
            )}
          </div>
        </details>
      )}
    </div>
  )
}
function Payment({ j, act, b, admin }) {
  const [bank, setBank] = useState('')
  const [amount, setAmount] = useState('')
  const request = last(j, 'ask_bank')
  if (!j.transfer) return null
  return (
    <section className={'lg-alert lg-stack ' + (j.credited ? 'green' : 'amber')}>
      <strong>
        {j.credited ? 'Transferencia acreditada' : 'Transferencia por verificar'} · {money(j.transfer)}
      </strong>
      {j.credited ? (
        <p>Ya se recibió este importe. {last(j, 'credit') && clock(last(j, 'credit').at)}</p>
      ) : (
        <>
          <p>Esperá la acreditación antes de entregar. Si el cliente ya transfirió, evitá cobrarle de nuevo.</p>
          {request && <strong>Verificación solicitada a las {clock(request.at)}</strong>}
          {admin ? (
            <details>
              <summary>Verificar en el banco</summary>
              <form
                className="lg-stack"
                onSubmit={(e) => {
                  e.preventDefault()
                  act('credit', { bank, amount })
                }}
              >
                <label>
                  Banco donde recibiste el pago
                  <select value={bank} required onChange={(e) => setBank(e.target.value)}>
                    <option value="">Elegir banco</option>
                    {b.data.banks.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Money label="Monto acreditado (Gs.)" value={amount} onChange={setAmount} required />
                <label className="lg-check">
                  <input type="checkbox" required />
                  Verifiqué el ingreso en la cuenta.
                </label>
                <button className="primary" disabled={amount !== Number(j.transfer)}>
                  Registrar transferencia
                </button>
              </form>
            </details>
          ) : (
            !request && <button onClick={() => act('ask_bank')}>Solicitar verificación al local</button>
          )}
        </>
      )}
    </section>
  )
}
function Deliver({ j, act, b, onComplete }) {
  const [reason, setReason] = useState('Sin respuesta')
  const [note, setNote] = useState('')
  const [amount, setAmount] = useState('')
  const cash = cashDue(j)
  const early = j.type !== 'shipping' && Date.parse(j.departure) > Date.parse(b.data.now)
  async function submit(e) {
    e.preventDefault()
    if (await act('delivered', { tender: cash ? amount : null, received: true }, 'Entrega y cobro registrados'))
      onComplete?.(j, amount)
  }
  return (
    <>
      {early && <p className="lg-alert amber">El horario de entrega comienza a las {clock(j.departure)}.</p>}
      {(j.adminCollected > 0 || j.stockReview) && <p className="lg-alert amber">Administración debe completar esta entrega. Avisá al local.</p>}
      {!j.adminCollected && !j.stockReview && !needsBank(j) && !early && (
        <form className="lg-soft lg-stack" onSubmit={submit}>
          {cash > 0 ? (
            <>
              <small>Cobrar en efectivo</small>
              <h2>{money(cash)}</h2>
              <Money required value={amount} onChange={setAmount} label="Efectivo recibido (Gs.)" />
              <div className="lg-row">
                <button type="button" onClick={() => setAmount(cash)}>
                  Monto exacto
                </button>
                {j.tender > cash && (
                  <button type="button" onClick={() => setAmount(j.tender)}>
                    {money(j.tender)}
                  </button>
                )}
              </div>
              <div className="lg-between">
                <strong>Vuelto</strong>
                <h2>{amount >= cash ? money(amount - cash) : '—'}</h2>
              </div>
            </>
          ) : (
            <strong>Ya pagó el total.</strong>
          )}
          <label className="lg-check">
            <input type="checkbox" required />
            {j.type === 'shipping'
              ? 'El destinatario recibió el paquete.'
              : cash
                ? 'Entregué el paquete y el vuelto.'
                : 'Entregué el paquete.'}
          </label>
          <button disabled={cash > 0 && amount < cash} className="primary">
            {cash ? 'Confirmar cobro y entrega' : 'Confirmar entrega'}
          </button>
        </form>
      )}
      <details>
        <summary>No pude entregar</summary>
        <form
          className="lg-stack"
          onSubmit={(e) => {
            e.preventDefault()
            act('issue', { reason, note }, 'Intento registrado. Devolvé el paquete al local.')
          }}
        >
          <label>
            ¿Qué pasó?
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              {['Sin respuesta', 'Dirección incorrecta', 'Rechazado', 'Fuera de horario', 'Otro'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Nota para administración
            <textarea required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <small>Devolvé el paquete al local. La transferencia acreditada se revisa aparte.</small>
          <button>Registrar intento fallido</button>
        </form>
      </details>
    </>
  )
}
export function NoteAction({ title, action, act, description, submit }) {
  return (
    <details>
      <summary>{title}</summary>
      <form
        className="lg-stack"
        onSubmit={(e) => {
          e.preventDefault()
          act(action, { note: e.currentTarget.elements.note.value })
        }}
      >
        <label>
          Motivo
          <textarea required maxLength={300} name="note" />
        </label>
        <label className="lg-check">
          <input required type="checkbox" />
          {description}
        </label>
        <button>{submit || title}</button>
      </form>
    </details>
  )
}
export function Stop({ j, r, b, admin = false, actions, onComplete, children }) {
  const act = (action, data = {}, msg) => b.act(action, { id: j.id, updated: j.updated, ...data }, msg)
  const cash = cashDue(j)
  const active = !done(j) && j.managed
  const local = active && !running(j)
  const assist = contactLink('Necesito ayuda con la entrega ' + code(j.number) + '.')
  return (
    <div className="lg-stack">
      <div className="lg-stack lg-tight">
        <small>
          {service[j.type]} · {dayLabel(j.day)} {j.type !== 'shipping' && range(j)}{' '}
          {j.eta && ' · Llegada ' + clock(j.eta)}
        </small>
        <h2>{j.name}</h2>
        {actions}
        <p>{[j.district, cityLabel(j.city), j.phone].filter(Boolean).join(' · ')}</p>
        {j.recipient && <p>Recibe {j.recipient}</p>}
        {j.reference?.split('\n').map((line,index)=><label key={index} className="cz-check"><input type="checkbox" disabled={admin||done(j)||!!r?.closed} checked={!!j.referenceChecks?.[index]} onChange={e=>act('check_ref',{index,done:e.target.checked},'Referencia actualizada')}/>{line}</label>)}
        {admin&&<div className="cz-order-info"><strong>{j.driverName?j.driverName+' · Ruta '+r?.code:j.type==='shipping'?'Encomienda':'Sin asignar'}</strong>
        {j.confirmed?<span>Coordinado con {j.recipient||j.name} por {j.operator} · {dayLabel(businessDate(j.confirmed))} {clock(j.confirmed)} · {j.via}</span>:<span>{j.sent?'Esperando confirmación':'Falta coordinar'}</span>}
        {j.payer&&<span>Transferencia de {j.payer}</span>}</div>}
        {admin && j.seller && <small>Revendedor · {j.seller}</small>}
        {j.note && <p>{j.note}</p>}
        {j.carrier && (
          <p>
            {j.carrier} · {j.document} {j.guide && '· Guía ' + j.guide}
          </p>
        )}
        {j.guide_url && <External href={j.guide_url}>Ver guía</External>}
      </div>
      {!done(j) && <Contact {...{ j, r, b, act, admin }} />}
      {j.issue && !done(j) && (
        <div className="lg-alert red">
          {j.issue} {j.returned ? '· Recibido en el local' : j.failed ? '· Pendiente de devolución' : ''}
        </div>
      )}
      <Contents j={j} />
      {j.adminCollected > 0 && <p className="lg-alert green">Cobrado en el local · {money(j.adminCollected)}</p>}
      {j.state === 'delivered_pending' && <p className="lg-alert amber">Entregado · Saldo pendiente en administración</p>}
      {cash > 0 && (!done(j) || j.state === 'delivered_paid') && (
        <div className="lg-between lg-block">
          <strong>{done(j) ? 'Efectivo' : 'A cobrar en efectivo'}</strong>
          <strong>{money(cash)}</strong>
          {j.tender >= cash && (
            <small>
              Paga con {money(j.tender)} · Vuelto {money(j.tender - cash)}
            </small>
          )}
        </div>
      )}
      {active && admin && j.flex && needsBank(j) && <small className="lg-alert amber">Verificá la transferencia y registrala desde «Editar pedido».</small>}
      {active && !(admin && j.flex) && !j.adminCollected && !j.hold && j.accepted && <Payment {...{ j, act, b, admin }} />}
      {local && !j.hold && r && j.packaged && !j.loaded && (
        <div className="lg-soft lg-stack">
          <strong>Verificar paquete</strong>
          <Scan label="Código de la etiqueta" onScan={(scan) => act('load', { scan })} />
        </div>
      )}
      {local && j.loaded && <p className="lg-alert green">Paquete verificado y cargado</p>}
      {running(j) && !j.failed && <Deliver {...{ j, b, act, onComplete }} />}
      {children?.(act)}
      {local && !j.hold && (
        <NoteAction
          act={act}
          title="Dejar en el local"
          action="hold"
          description="El paquete queda en el local para reprogramar."
        />
      )}
      {!admin && assist && !done(j) && <External href={assist}>Consultar con el local</External>}
      <History j={j} />
    </div>
  )
}
