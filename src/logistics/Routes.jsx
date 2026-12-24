import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUp, ArrowDown, ChevronRight, MapPin, Plus } from 'lucide-react'
import { businessDate } from '../lib/operationDates'
import { ActionButton } from './ActionButton'
import {
  byRoute,
  cashDue,
  cityLabel,
  clock,
  code,
  adminCanAssign,
  assignmentNotice,
  scheduleNotice,
  coordinates,
  dayLabel,
  done,
  iso,
  mapLegs,
  money,
  nearest,
  origin,
  range,
  reconcile,
  suggestedHours,
  status,
  total,
  wa,
} from './model'
import { External, Money } from './ui'

export function Row({ j, b, open, index }) {
  const r = b.data.routes.find((a) => a.id === j.route)
  const [color, text] = status(j, r, b.data.now)
  return (
    <button className="lg-item" onClick={() => open(j.id)}>
      <span className="lg-avatar">
        {index ||
          j.name
            ?.split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((s) => s[0])
            .join('')}
      </span>
      <span className="lg-grow">
        <strong>{j.name}</strong>
        <small>
          {code(j.number)} · {cityLabel(j.city) || 'Falta ciudad'}
          {j.eta ? ' · ' + clock(j.eta) : ''}
        </small>
        <small>{dayLabel(j.day)} · {range(j)} · {r?r.name+' · Ruta '+r.code:j.type==='shipping'?'Encomienda':'Sin asignar'}</small>
        <small>{j.confirmed?'Coordinado con '+(j.recipient||j.name)+' por '+(j.operator||'el equipo')+' · '+clock(j.confirmed)+' · '+j.via:j.sent?'Esperando respuesta':'Falta coordinar'}</small>
      </span>
      <span className={'lg-pill ' + color}>{text}</span>
      <ChevronRight size={16} />
    </button>
  )
}
export function MapLinks({ jobs }) {
  const legs = mapLegs(jobs)
  return (
    <div className="lg-row">
      {legs.map((l) => (
        <External key={l.label} href={l.href}>
          <MapPin size={17} />
          {l.label}
        </External>
      ))}
      {!!jobs.length && !legs.length && (
        <small>
          Hay enlaces sin coordenadas visibles. Usá «Ver ubicación» en cada parada o pegá el enlace completo
          para armar el recorrido.
        </small>
      )}
    </div>
  )
}
function Diagram({ jobs, open }) {
  const points = jobs.map((j) => coordinates(j.map))
  if (!points.length || points.includes(null)) return null
  points.unshift(origin)
  const yy = points.map((p) => p[0]),
    xx = points.map((p) => p[1])
  const a = Math.min(...xx),
    d = Math.max(...yy)
  const scale = Math.min(310 / Math.max(0.001, Math.max(...xx) - a), 144 / Math.max(0.001, d - Math.min(...yy)))
  const markers = points.map(([y, x]) => [24 + (x - a) * scale, 20 + (d - y) * scale])
  return (
    <div>
      <svg className="lg-diagram" viewBox="0 0 360 190" aria-label="Orden de las paradas desde el local">
        <polyline
          points={markers.map((p) => p.join(',')).join(' ')}
          fill="none"
          stroke="#81ac9f"
          strokeDasharray="5 3"
          strokeWidth="2"
        />
        {markers.map(([x, y], idx) => (
          <g
            key={idx}
            onClick={() => {
              if (idx) open(jobs[idx - 1].id)
            }}
          >
            <circle cx={x} cy={y} r={idx ? 11 : 17} fill={idx ? '#09735a' : '#21362d'} />
            <text x={x} y={y + 4} fontSize="11" fill="#fff" textAnchor="middle">
              {idx || 'Local'}
            </text>
          </g>
        ))}
      </svg>
      <small>Orden en línea recta. Verificá las calles y los horarios en Maps.</small>
    </div>
  )
}
export function Totals({ r, jobs }) {
  const t = reconcile(r, jobs)
  return (
    <section className="lg-soft lg-stack">
      <div className="lg-between">
        <strong>{r.closed ? 'Efectivo rendido' : 'Efectivo para rendir'}</strong>
        <h2>{money(r.closed ? r.counted : t.expected)}</h2>
        {r.submitted&&<p>Declaró {money(r.declared)} · Diferencia {money(r.declared-t.expected)} · {r.difference_note}</p>}
      </div>
      <div className="lg-between">
        Fondo inicial<strong>{money(r.funds)}</strong>
      </div>
      <div className="lg-between">
        Cobros en efectivo<strong>+ {money(t.cash)}</strong>
      </div>
      <div className="lg-between">
        Gastos de la ruta<strong>− {money(r.budget)}</strong>
      </div>
      {r.budget_note && <small>{r.budget_note}</small>}
      <small>
        {money(t.bank)} en transferencias acreditadas · {r.returned_count} paquetes devueltos al local
      </small>
      {r.closed && (
        <strong>
          Recibió {r.settler} · {clock(r.closed)} · Diferencia {money(0)}
        </strong>
      )}
    </section>
  )
}
function CloseRoute({ r, jobs, act, b }) {
  const [count, setCount] = useState('')
  const [amount, setAmount] = useState('')
  const t = reconcile(r, jobs)
  return (
    <>
      <Totals {...{ r, jobs }} />
      {!r.closed && (
        <>
          {r.started && (
            <details>
              <summary>Registrar gasto autorizado</summary>
              <form
                className="lg-stack"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const form = e.currentTarget
                  if (
                    await act('expense', {
                      amount,
                      category: form.elements.category.value,
                      note: form.elements.note.value,
                    })
                  ) {
                    form.reset()
                    setAmount('')
                  }
                }}
              >
                <label>
                  Categoría
                  <select required name="category">
                    <option value="">Elegir categoría</option>
                    {b.data.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Motivo
                  <input name="note" required maxLength={140} />
                </label>
                <Money
                  label="Pagado con efectivo de la ruta (Gs.)"
                  required
                  value={amount}
                  onChange={setAmount}
                />
                <button disabled={!amount || amount > t.expected}>Registrar egreso</button>
              </form>
            </details>
          )}
          {t.pending ? (
            <p className="lg-alert amber">Faltan {t.pending} entregas o devoluciones por verificar.</p>
          ) : (
            <form
              className="lg-stack"
              onSubmit={(e) => {
                e.preventDefault()
                act('settle', { counted: count, note:e.currentTarget.elements.review?.value||null, km: e.currentTarget.elements.km.value || 0 })
              }}
            >
              {r.submitted&&r.declared!==t.expected&&<label>¿Cómo se resolvió la diferencia?<input required name="review" maxLength={300}/></label>}
                  <Money label="Efectivo contado en el local (Gs.)" value={count} onChange={setCount} required />
              <label>
                Kilómetros recorridos (opcional)
                <input name="km" type="number" min="0" step="0.1" />
              </label>
              {count !== '' && <strong>Diferencia {money(count - t.expected)}</strong>}
              <label className="lg-check">
                <input required type="checkbox" />
                Recibí y conté el efectivo de la ruta.
              </label>
              <button className="primary" disabled={count !== t.expected}>
                {r.started || jobs.length ? 'Confirmar rendición' : 'Cerrar ruta vacía y devolver fondo'}
              </button>
            </form>
          )}
        </>
      )}
    </>
  )
}
export function NewRoute({ b, day, select, stop }) {
  const [date, setDay] = useState(day)
  const [times, setTimes] = useState(() =>
    stop?.departure ? [clock(stop.departure), clock(stop.finish)] : suggestedHours(day, b.data.now),
  )
  const hours = { departure: iso(date, times[0]), finish: iso(date, times[1]) }
  const drivers = b.data.drivers.filter((d) => d.active)
  async function submit(e) {
    e.preventDefault()
    const form = e.currentTarget
    const details = form.closest('details')
    if (Date.parse(hours.finish) <= Date.parse(hours.departure)) {
      b.setError('La hora de fin debe ser posterior a la salida.')
      return
    }
    const res = await b.act(
      'route',
      {
        ...Object.fromEntries(new FormData(form)),
        ...hours,
        adminOverride: true,
      },
      stop ? 'Ruta creada. Revisá el repartidor y tocá Asignar.' : 'Ruta creada',
    )
    if (res) {
      select(res.route)
      details.open = false
    }
  }
  if (!drivers.length)
    return (
      <Link className="lg-btn" to="/admin/seguridad">
        Crear cuenta de repartidor
      </Link>
    )
  return (
    <details className="lg-box">
      <summary>
        <Plus size={16} /> {stop ? 'Crear ruta para este pedido' : 'Crear ruta'}
      </summary>
      <form className="lg-stack" onSubmit={submit}>
        <div className="lg-two">
          <label>
            Nombre de la ruta
            <input required name="label" maxLength={80} placeholder="Ej. Este" />
          </label>
          <label>
            Repartidor
            <select name="driver" required>
              <option value="">Elegir</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Día
            <input
              type="date"
              required
              value={date}
              readOnly={!!stop}
              onChange={(e) => {
                setDay(e.target.value)
                setTimes(suggestedHours(e.target.value, b.data.now))
              }}
            />
          </label>
          <label>
            Cupo de entregas
            <input name="capacity" type="number" defaultValue="10" required min={1} max={50} />
          </label>
        </div>
        <div className="lg-row">
          <button type="button" onClick={() => setTimes(['09:30', '13:00'])}>
            Mañana
          </button>
          <button type="button" onClick={() => setTimes(['14:00', '18:00'])}>
            Tarde
          </button>
        </div>
        <div className="lg-two">
          {['Salida del local', 'Fin previsto'].map((l, i) => (
            <label key={l}>
              {l}
              <input
                type="time"
                required
                value={times[i]}
                onChange={(e) => setTimes(times.map((t, k) => (k === i ? e.target.value : t)))}
              />
            </label>
          ))}
        </div>
        <ActionButton className="primary" warning={scheduleNotice(hours, b.data.now)}>Guardar ruta</ActionButton>
      </form>
    </details>
  )
}
function Manifest({ r, b, open, settlement }) {
  const [funds, setFunds] = useState('')
  const jobs = byRoute(b.data.jobs, r)
  const loose = b.data.jobs.filter((j) => !j.route && adminCanAssign(j, r))
  const act = (action, data = {}) => b.act(action, { route: r.id, updated: r.updated, ...data })
  const expected = total(
    jobs.filter((j) => !done(j)),
    cashDue,
  )
  const routeMsg =
    'Hola, ' +
    r.name +
    '. Tenés asignada la ruta ' +
    r.code +
    ' · ' +
    r.label +
    ' del ' +
    dayLabel(businessDate(r.departure)) +
    '. Salida ' +
    clock(r.departure) +
    '. ' +
    jobs.length +
    ' entregas. Efectivo previsto ' +
    money(expected) +
    '. Abrí tu recorrido con tu cuenta en ' +
    location.origin +
    '/delivery?ruta=' +
    r.id
  function reorder(rows) {
    act('sort', { ids: rows.map((j) => j.id) })
  }
  function move(i, k) {
    const a = [...jobs]
    a.splice(k, 0, a.splice(i, 1)[0])
    reorder(a)
  }
  const suggestion = nearest(jobs)
  return (
    <article className="lg-box lg-stack">
      <div>
        <small>
          Ruta {r.code} · {dayLabel(businessDate(r.departure))} · {range(r)}
        </small>
        <h2>
          {r.label} · {r.name}
        </h2>
      </div>
      {settlement ? (
        <CloseRoute {...{ r, jobs, act, b }} />
      ) : (
        <>
          <div className="lg-between">
            <strong>
              {jobs.length} de {r.capacity} paradas
            </strong>
            <small>
              {jobs.filter((j) => j.packaged).length} listos · {jobs.filter((j) => j.loaded).length} cargados
            </small>
          </div>
          {!r.started && !r.closed && (
            <details open={!jobs.length}>
              <summary>Agregar pedidos compatibles · {loose.length}</summary>
              {loose.map((j) => (
                <div className="lg-between lg-block" key={j.id}>
                  <div>
                    <strong>
                      {j.name} · {cityLabel(j.city)}
                    </strong>
                    <small>
                      {code(j.number)} · {range(j)}
                    </small>
                  </div>
                  <ActionButton
                    warning={assignmentNotice(j, r, b.data.now)}
                    disabled={jobs.length >= r.capacity}
                    onClick={() => b.act('assign', { id: j.id, updated: j.updated, route: r.id, adminOverride: true })}
                  >
                    Asignar
                  </ActionButton>
                </div>
              ))}
              {!loose.length && <small>Revisá las fechas, horarios y pedidos sin programar en Entregas.</small>}
            </details>
          )}
          <Diagram jobs={jobs} open={open} />
          <MapLinks jobs={jobs} />
          {!r.started && jobs.length > 1 && suggestion && (
            <button onClick={() => reorder(suggestion)}>Ordenar por cercanía desde el local</button>
          )}
          <p className="lg-soft">
            Efectivo por cobrar {money(expected)} · Vuelto previsto {money(reconcile(r, jobs).change)}
          </p>
        </>
      )}
      <div className="lg-list">
        {jobs.map((j, i) => (
          <div key={j.id} className="lg-row lg-nowrap">
            <Row {...{ b, j, open }} index={i + 1} />
            {!r.started && !settlement && (
              <div className="lg-row lg-nowrap">
                <button
                  className="lg-icon"
                  aria-label="Subir parada"
                  disabled={!i}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  className="lg-icon"
                  aria-label="Bajar parada"
                  disabled={i === jobs.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown size={16} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {!settlement && !r.started && !r.closed && (
        <>
          {!r.funded && (
            <details>
              <summary>Cambiar repartidor</summary>
              <form
                className="lg-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  act('driver', { driver: e.currentTarget.elements.driver.value })
                }}
              >
                <select name="driver" required aria-label="Nuevo repartidor">
                  <option value="">Seleccionar</option>
                  {b.data.drivers
                    .filter((d) => d.active && d.id !== r.driver)
                    .map((d) => (
                      <option value={d.id} key={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
                <button>Reasignar</button>
              </form>
            </details>
          )}
          <External href={wa(r.phone, routeMsg)}>Avisar al repartidor por WhatsApp</External>
          {r.notified ? (
            <small>Aviso registrado a las {clock(r.notified)}</small>
          ) : (
            <button onClick={() => act('notified')}>Ya envié el recorrido</button>
          )}
          {r.funded ? (
            <p className="lg-alert green">Fondo registrado · {money(r.funds)}</p>
          ) : (
            <form
              className="lg-stack"
              onSubmit={(e) => {
                e.preventDefault()
                act('fund', { funds })
              }}
            >
              <Money label="Fondo para vuelto (Gs.)" required value={funds} onChange={setFunds} />
              <small>Ingresá 0 si sale sin fondo. Se mueve desde Efectivo hacia Efectivo en reparto.</small>
              <label className="lg-check">
                <input type="checkbox" required />
                Verifiqué el fondo con {r.name}.
              </label>
              <button disabled={funds === '' || !jobs.length} className="primary">
                Confirmar fondo
              </button>
            </form>
          )}
        </>
      )}
    </article>
  )
}
export function Routes({ b, day, open, tab }) {
  const [id, select] = useState('')
  const settlement = tab === 'Rendiciones'
  const rows = b.data.routes.filter((r) => settlement || !r.closed)
  const r = rows.find((a) => a.id === id) || rows[0]
  return (
    <div className="lg-columns">
      <aside className="lg-stack">
        {!settlement && (
          <>
            {b.data.drivers.length > 0 && (
              <Link className="lg-btn" to="/admin/seguridad">
                Administrar repartidores
              </Link>
            )}
            {tab === 'Repartidores' && b.data.drivers.length > 0 && (
              <div className="lg-box lg-stack">
                {b.data.drivers.map((d) => (
                  <div key={d.id}>
                    <strong>{d.name}</strong>
                    <small>
                      {d.phone} · {d.active ? 'Activo' : 'Inactivo'}
                    </small>
                  </div>
                ))}
              </div>
            )}
            <NewRoute {...{ b, day, select }} />
          </>
        )}
        {rows.map((a) => (
          <button key={a.id} aria-pressed={r?.id === a.id} className="lg-choice" onClick={() => select(a.id)}>
            <strong>
              Ruta {a.code} · {a.label} · {a.name}
            </strong>
            <small>
              {dayLabel(businessDate(a.departure))} · {range(a)} ·{' '}
              {a.closed ? 'Rendida' : a.started ? 'En recorrido' : a.notified ? 'Avisada' : 'Asignada'}
            </small>
          </button>
        ))}
      </aside>
      {r ? (
        <Manifest key={r.id} {...{ r, b, open, settlement }} />
      ) : (
        <p className="lg-empty">Todavía no hay rutas para mostrar.</p>
      )}
    </div>
  )
}
