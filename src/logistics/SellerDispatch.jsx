import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Plus } from 'lucide-react'
import { getMyOperationHome } from '../lib/operationApi'
import { contactLink } from '../lib/resellerContact'
import { cityLabel, clock, code, dayLabel, done, money, range, running, service, status } from './model'
import { External, Feedback, History } from './ui'

export function SellerDispatch({ id, b }) {
  const [note, setNote] = useState('')
  const [week, setWeek] = useState(null)
  useEffect(() => {
    let alive = true
    if (!id)
      getMyOperationHome()
        .then((s) => {
          if (alive) setWeek(s.weeks?.[0])
        })
        .catch(() => {})
    return () => {
      alive = false
    }
  }, [id])
  const jobs = b.data?.jobs || []
  const active = jobs.filter((j) => !done(j))
  if (!id)
    return (
      <section className="lg lg-stack">
        <div className="lg-box lg-between lg-overview">
          <Link to="/panel/ganancias" className="lg-grow">
            <small>Ganancia de esta semana ↗</small>
            {week && (
              <>
                <h2>{money(week.commission)}</h2>
                <small>
                  {week.delivered} {week.delivered === 1 ? 'entregado' : 'entregados'} · Pago previsto{' '}
                  {dayLabel(week.payment_day)}
                </small>
              </>
            )}
          </Link>
          <Link className="lg-btn primary" to="/panel/pedidos/nuevo">
            <Plus size={20} />
            Crear pedido
          </Link>
        </div>
        <Feedback b={b} />
        {active.length > 0 && (
          <div className="lg-box lg-stack">
            <h2>En seguimiento · {active.length}</h2>
            {active.map((j) => {
              const [tone, label] = status(j, null, b.data.now)
              return (
                <Link key={j.id} className="lg-item" to={'/panel/ventas/' + j.id}>
                  <span className="lg-grow">
                    <strong>{j.name}</strong>
                    <small>
                      {code(j.number)} · {cityLabel(j.city)} · {dayLabel(j.day)}
                    </small>
                  </span>
                  <span className={'lg-pill ' + tone}>
                    {j.quote && !j.accepted && !j.hold ? 'Ver propuesta' : label}
                  </span>
                  <ArrowRight size={16} />
                </Link>
              )
            })}
          </div>
        )}
      </section>
    )
  const j = jobs[0]
  if (!j)
    return b.error ? (
      <div className="lg">
        <Feedback b={b} />
      </div>
    ) : null
  const [tone, label] = status(j, null, b.data.now)
  const act = (a, x) => b.act(a, { id: j.id, updated: j.updated, ...x })
  return (
    <section className="lg lg-box lg-stack">
      <Feedback b={b} />
      <div className="lg-between">
        <h2>{service[j.type]}</h2>
        <span className={'lg-pill ' + tone}>{label}</span>
      </div>
      <p>
        {dayLabel(j.day)} · {j.type === 'shipping' ? j.carrier : range(j)}{' '}
        {j.eta && ' · Llegada estimada ' + clock(j.eta)}
      </p>
      {j.guide && (
        <p>
          Guía {j.guide} {j.guide_url && <External href={j.guide_url}>Seguir envío</External>}
        </p>
      )}
      {j.hold && !done(j) && <p className="lg-alert">Estamos revisando la entrega con el local.</p>}
      {j.quote && !j.accepted && !j.hold && !done(j) && (
        <div className="lg-soft lg-stack">
          <strong>Propuesta Express · Envío {money(j.fee)}</strong>
          <p>{j.quote}</p>
          <p>Total del cliente {money(j.total)}</p>
          <button disabled={b.busy} className="primary" onClick={() => act('accept', {})}>
            El cliente acepta el horario y el total
          </button>
        </div>
      )}
      <History j={j} />
      {!done(j) && !running(j) && !j.loaded && !j.hold && (
        <details>
          <summary>Pedir otro horario o corregir datos</summary>
          <form
            className="lg-stack"
            onSubmit={(e) => {
              e.preventDefault()
              act('request_change', { note })
            }}
          >
            <label>
              ¿Qué necesitás cambiar?
              <textarea
                required
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ej. El cliente puede recibir mañana de tarde"
              />
            </label>
            <small>El envío quedará en pausa hasta que el local lo reprograme.</small>
            <button disabled={b.busy || !note.trim()}>Solicitar cambio</button>
          </form>
        </details>
      )}
      {contactLink() && (
        <External href={contactLink('Hola, tengo una consulta sobre ' + code(j.number) + '.')}>
          Consultar con Camaraza
        </External>
      )}
    </section>
  )
}
