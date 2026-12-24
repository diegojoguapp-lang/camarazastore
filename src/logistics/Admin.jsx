import {Proposals} from './Proposals'
import {CourierMoney,RateEditor} from './CourierMoney'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowRight, Search } from 'lucide-react'
import { businessDate, operationRange } from '../lib/operationDates'
import {
  atLeast,
  cityLabel,
  clock,
  code,
  compact,
  contactState,
  dayLabel,
  delivered,
  done,
  last,
  money,
  needsBank,
  running,
  service,
  slotTimes,
  total,
} from './model'
import { Feedback, Money, Refresh, Sheet, useBoard } from './ui'
import { Row, Routes } from './Routes'
import { AdminStop } from './AdminStop'
import { FlexibleSale } from '../components/FlexibleSale'

const tabs = [
  'Entregas',
  'Solicitudes',
  'Express',
  'Preparación',
  'Planificar rutas',
  'Repartidores',
  'Incidencias',
  'Rendiciones',
  'Encomiendas',
  'Zonas y tarifas',
  'Resultados',
]
function stage(j) {
  if (done(j)) return delivered(j) ? 4 : 6
  if (j.hold || j.failed) return 5
  if (running(j)) return 3
  if (j.packaged) return 2
  return j.confirmed ? 1 : 0
}
const titles = [
  'Por confirmar',
  'Confirmados',
  'Listos',
  'En camino',
  'Entregados',
  'Con incidencia',
  'Cancelados o devueltos',
]
function attention(j, b) {
  if (j.state === 'delivered_pending') return 'Falta cobrar'
  if (done(j)) return ''
  if (j.failed || j.hold) return j.issue || 'En espera'
  if (needsBank(j) && (running(j) || last(j, 'ask_bank') || j.type === 'shipping'))
    return 'Verificar transferencia'
  if (!j.managed) return 'Completar datos'
  if (running(j)) return j.eta && Date.parse(j.eta) < Date.parse(b.data.now) ? 'Demora' : ''
  if (!j.confirmed)
    return contactState(
      j,
      b.data.routes.find((r) => r.id === j.route),
      b.data.now,
    )[1]
  if (!j.route && j.type !== 'shipping') return 'Asignar ruta'
  return ''
}
function Zones({ b }) {
  const blank = { zone: '', city: '', active: true, price: '',am_limit:'',pm_limit:'' }
  const [f, set] = useState(blank)
  return (
    <div className="lg-columns">
      <form
        className="lg-box lg-stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if(!f.zone.trim())return b.setError('Ingresá la zona.')
          if(f.city.trim().length<2)return b.setError('Ingresá una ciudad de al menos dos letras.')
          if (await b.act('zone', {...f,zone:f.zone.trim(),city:f.city.trim()}, 'Tarifa guardada')) set(blank)
        }}
      >
        <h2>{f.edit ? 'Editar tarifa' : 'Agregar ciudad'}</h2>
        <label>
          Zona
          <input
            list="lg-zones"
            value={f.zone}
            required
            maxLength={60}
            onChange={(e) => set({ ...f, zone: e.target.value })}
          />
        </label>
        <datalist id="lg-zones">
          {[...new Set(b.data.zones.map((z) => z.zone))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </datalist>
        <label>
          Ciudad
          <input
            minLength={2} value={f.city}
            disabled={f.edit}
            required
            maxLength={80}
            onChange={(e) => set({ ...f, city: e.target.value })}
          />
        </label>
        <Money
          label="Tarifa normal (Gs.)"
          required
          value={f.price}
          onChange={(price) => set({ ...f, price })}
        />
        <div className="lg-two">{['am_limit','pm_limit'].map(k=><label key={k}>Cupo de {k==='am_limit'?'mañana':'tarde'}<input type="number" value={f[k]??''} min="0" max="999" placeholder="Sin límite" onChange={e=>set({...f,[k]:e.target.value})}/></label>)}</div>
        <small>Dejá el cupo vacío si no hay límite. Con 0 cerrás ese turno.</small>
        <label className="lg-check">
          <input type="checkbox" checked={f.active} onChange={(e) => set({ ...f, active: e.target.checked })} />
          Ofrecer en nuevos pedidos
        </label>
        <button className="primary">Guardar tarifa</button>
        {f.edit && (
          <button type="button" onClick={() => set(blank)}>
            Cancelar edición
          </button>
        )}
        <small>El precio se aplica a pedidos nuevos. El adicional de Express se cotiza aparte.</small>
      </form>
      <section className="lg-box lg-stack">
        <h2>Ciudades y tarifas</h2>
        <p>
          Mañana de 09:30 a 13:00 · Tarde de 14:00 a 18:00. Cierres a las 08:30 y 12:30. Encomiendas hasta las
          13:00.
        </p>
        {b.data.zones.map((z) => (
          <div key={z.city} className="lg-item">
            <span className="lg-grow">
              <strong>{cityLabel(z.city)}</strong>
              <small>
                {z.zone} · {z.active ? 'Activa' : 'Pausada'} · Cupos {z.am_limit??'libres'} / {z.pm_limit??'libres'}
              </small>
            </span>
            <strong>{money(z.price)}</strong>
            <button
              onClick={() => {
                set({ ...z, edit: true })
                window.scrollTo({ top: 0 })
              }}
            >
              Editar
            </button>
          </div>
        ))}
        {!b.data.zones.length && (
          <p className="lg-empty">Agregá la primera ciudad para habilitar los pedidos con delivery.</p>
        )}
      </section>
    </div>
  )
}
function Results({ b }) {
  const { jobs, routes, day } = b.data
  const paid = jobs.filter(
    (j) =>
      j.state === 'delivered_paid' &&
      j.delivered &&
      businessDate(j.delivered) >= day &&
      businessDate(j.delivered) <= b.end,
  )
  const attempts = jobs.flatMap((j) =>
    j.history.filter((h) => h.kind === 'issue' && businessDate(h.at) >= day && businessDate(h.at) <= b.end),
  )
  const cost = total(routes.filter(r=>businessDate(r.departure)>=day&&businessDate(r.departure)<=b.end), (r) => r.budget),
    fees = total(paid, (j) => j.fee)
  const timed = paid.filter((j) => j.finish && j.type !== 'shipping')
  const inTime = timed.filter(
    (j) =>
      Date.parse(j.delivered) <= Date.parse(j.finish) && Date.parse(j.delivered) >= Date.parse(j.departure),
  )
  return (
    <div className="lg-stack">
      <div className="lg-stats">
        {[
          ['Programadas',jobs.filter(j=>j.day>=day&&j.day<=b.end&&j.state!=='cancelled').length],
          ['Entregas cobradas', paid.length],
          ['Ganancias definidas',money(total(b.data.earnings,e=>e.amount))],
          ['Rendiciones cerradas',routes.filter(r=>r.closed&&businessDate(r.closed)>=day&&businessDate(r.closed)<=b.end).length],
          ['En horario', inTime.length + ' de ' + timed.length],
          ['Intentos fallidos', attempts.length],
          ['Envíos cobrados', money(fees)],
          ['Gastos de ruta', money(cost)],
          ['Saldo de envíos', money(fees - cost)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <div className="lg-box lg-stack">
        <h2>Resultados del reparto</h2>
        <p>
          {total(routes, (r) => r.distance)} km · Costo registrado por entrega{' '}
          {paid.length ? money(Math.round(cost / paid.length)) : '—'}
        </p>
        <small>
          Se toman las entregas según la fecha de cobro y los gastos cargados en rutas que salieron en el
          período. No incluye gastos generales del local.
        </small>
        {b.data.drivers.map((d) => {
          const rs = routes.filter((r) => r.driver === d.id)
          const deliveries = paid.filter((j) => rs.some((r) => r.id === j.route))
          return (
            <div className="lg-between lg-block" key={d.id}>
              <div>
                <strong>{d.name}</strong>
                <small>
                  {rs.length} rutas · {deliveries.length} entregados · {total(rs, (r) => r.returned_count)}{' '}
                  devueltos
                </small>
              </div>
              <span>Gastos {money(total(rs, (r) => r.budget))}</span>
            </div>
          )
        })}
        {attempts.length > 0 && (
          <>
            <h3>Motivos de intento fallido</h3>
            {Object.entries(
              attempts.reduce((acc, a) => {
                const reason = a.note?.split(' · ')[0] || 'Otro'
                acc[reason] = (acc[reason] || 0) + 1
                return acc
              }, {}),
            ).map(([key, n]) => (
              <p key={key}>
                {key} · {n}
              </p>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
function Desk({ tab, b, open, go, day }) {
  const [search, query] = useState('')
  const [filter, setFilter] = useState(-1)
  const [city, choose] = useState('')
  const [shift, changeShift] = useState('')
  const { jobs, now } = b.data
  const active = jobs.filter((j) => !done(j))
  const match = (j) =>
    [code(j.number), j.city, j.phone, j.seller, j.name, j.items.map((i) => i.name).join(' ')].some((s) =>
      compact(s).includes(compact(search.trim())),
    )
  const dates = jobs.filter((j) => j.day === day)
  const toSchedule = j => j.day === day && j.managed && j.type === 'delivery' && !j.departure && !done(j)
  const waiting=active.filter(j=>!j.route&&!running(j)&&['delivery','express'].includes(j.type)&&match(j))
  const requests=b.data.proposals.filter(q=>q.state==='pending')
  const main = tab === 'Entregas'
  const rows = jobs
    .filter(
      (j) =>
        match(j) &&
        (!city || city === j.city) &&
        (!shift || (shift === 'later' ? toSchedule(j) :
          j.departure && (clock(j.departure) < '14:00' ? 'am' : 'pm') === shift)),
    )
    .filter((j) =>
      main
        ? filter < 0 || stage(j) === filter
        : tab === 'Express'
          ? j.type === 'express'
          : tab === 'Encomiendas'
            ? j.type === 'shipping' || j.type === 'transportadora'
            : tab === 'Incidencias'
              ? j.failed || j.hold || j.history.some((h) => h.kind === 'issue')
              : !j.packaged && !done(j) && !running(j),
    )
  const alerts = rows
    .filter((j) => attention(j, b))
    .sort((a, c) => Number(!!last(c, 'ask_bank')) - Number(!!last(a, 'ask_bank')))
  return (
    <div className="lg-stack">
      {main&&requests.length>0&&<button className="primary" onClick={()=>go('Solicitudes')}>Revisar solicitudes de venta · {requests.length}</button>}
      {main&&waiting.length>0&&<details className="lg-box"><summary>Sin asignar · {waiting.length}</summary>
      {waiting.map(j=><div key={j.id} className="lg-between lg-block"><span>{code(j.number)} · {j.name} · {dayLabel(j.day)} · {j.departure ? clock(j.departure) : 'Horario por coordinar'}</span><button onClick={()=>open(j.id)}>Asignar repartidor</button></div>)}
      <button onClick={()=>go('Planificar rutas')}>Crear ruta</button></details>}
      {tab==='Preparación'&&b.data.pickupQueue.filter(p=>!p.ready&&compact(p.name+code(p.number)).includes(compact(search))).map(p=><div key={p.id} className="lg-box lg-stack"><strong>{code(p.number)} · {p.name} · {dayLabel(p.day)}</strong><small>{p.personal?'Retiro del revendedor':'Retiro en Caja'}</small>
      {p.lines?.map((l,i)=><span key={i}>{l}</span>)}
      <div className="lg-row">
        <FlexibleSale saleId={p.id} label="Editar pedido" onSaved={b.refresh}/>
        <FlexibleSale saleId={p.id} mode="collect" label="Cobrar o entregar" onSaved={b.refresh}/>
        <button onClick={()=>window.confirm('¿Paquete listo para retirar en Caja?')&&b.act('ready_pickup',{id:p.id},'Preparado para Caja')}>Marcar preparado</button>
      </div></div>)}
      {main && (
        <div className="lg-stats">
          {titles.slice(0, 6).map((name, i) => (
            <button key={name} aria-pressed={filter === i} onClick={() => setFilter(filter === i ? -1 : i)}>
              <small>{name}</small>
              <strong>{jobs.filter((j) => stage(j) === i).length}</strong>
            </button>
          ))}
        </div>
      )}
      <div className="lg-tools">
        <div className="lg-search">
          <Search size={18} />
          <input
            aria-label="Buscar pedido"
            type="search"
            value={search}
            placeholder="Pedido, cliente, teléfono, producto o revendedor"
            onChange={(e) => query(e.target.value)}
          />
        </div>
        <select value={city} onChange={(e) => choose(e.target.value)} aria-label="Filtrar por ciudad">
          <option value="">Todas las ciudades</option>
          {[...new Set(jobs.map((j) => j.city).filter(Boolean))].map((c) => (
            <option value={c} key={c}>
              {cityLabel(c)}
            </option>
          ))}
        </select>
        <select aria-label="Turno" value={shift} onChange={(e) => changeShift(e.target.value)}>
          <option value="">Todos los horarios</option>
          <option value="later">Por coordinar · {dayLabel(day)}</option>
          <option value="am">Mañana</option>
          <option value="pm">Tarde</option>
        </select>
        {(filter !== -1 || search || city || shift) && (
          <button
            onClick={() => {
              query('')
              choose('')
              changeShift('')
              setFilter(-1)
            }}
          >
            Limpiar
          </button>
        )}
      </div>
      {main && filter === -1 && !search && (
        <div className="lg-columns wide">
          <section className="lg-box">
            <div className="lg-between">
              <h2>Necesitan tu atención</h2>
              <small>
                {alerts.length} {alerts.length === 1 ? 'pendiente' : 'pendientes'}
              </small>
            </div>
            <div className="lg-alerts">
              {alerts.map((j) => (
                <button className="lg-item" key={j.id} onClick={() => open(j.id)}>
                  <span className="lg-grow">
                    <strong>{j.name}</strong>
                    <small>
                      {code(j.number)} · {cityLabel(j.city)} · {dayLabel(j.day)}
                    </small>
                  </span>
                  <span className="lg-action">{attention(j, b)}</span>
                  <ArrowRight size={16} />
                </button>
              ))}
              {!alerts.length && <p className="lg-empty">Sin avisos pendientes.</p>}
            </div>
          </section>
          <section className="lg-box lg-stack">
            <h2>Entregas del {dayLabel(day)}</h2>
            <button className="lg-between" aria-pressed={shift === 'later'} onClick={() => changeShift(shift === 'later' ? '' : 'later')}>
              <strong>Horario por coordinar</strong><span>{dates.filter(toSchedule).length}</span>
            </button>
            {Object.entries(slotTimes).map(([k, [a, z]]) => (
              <div className="lg-block" key={k}>
                <div className="lg-between">
                  <strong>{k === 'am' ? 'Mañana' : 'Tarde'}</strong>
                  <p>
                    {a} a {z}
                  </p>
                </div>
                <small>
                  {
                    dates.filter(
                      (j) =>
                        j.departure &&
                        !done(j) &&
                        j.type !== 'shipping' &&
                        (clock(j.departure) < '14:00' ? 'am' : 'pm') === k,
                    ).length
                  }{' '}
                  pendientes ·{' '}
                  {atLeast(day, a, now, k === 'am' ? 60 : 90)
                    ? 'Cierre ' + (k === 'am' ? '08:30' : '12:30')
                    : 'Franja cerrada · Podés cargar sin horario'}
                </small>
              </div>
            ))}
            <button onClick={() => go('Preparación')}>Ver preparación</button>
          </section>
        </div>
      )}
      <section className="lg-box lg-stack">
        <div className="lg-between">
          <h2>
            {main ? (filter === -1 ? 'Todos los pedidos' : titles[filter]) : tab} · {rows.length}
          </h2>
          <small>Incluye abiertos de otras fechas ({active.filter((j) => j.day !== day).length})</small>
        </div>
        <div className="lg-list">
          {rows.map((j) => (
            <div className="lg-between lg-record" key={j.id}>
              <Row {...{ j, b, open }} />
              <small>
                {service[j.type]} · {dayLabel(j.day)}
              </small>
              <strong>{money(j.total)}</strong>
            </div>
          ))}
        </div>
        {!rows.length && <p className="lg-empty">Sin pedidos para esta selección.</p>}
      </section>
    </div>
  )
}

export function Dispatch() {
  const [params, setParams] = useSearchParams()
  const [day, change] = useState(businessDate())
  const [period, setPeriod] = useState(operationRange('this_week'))
  const [tab, set] = useState(params.get('solicitud')?'Solicitudes':tabs[0])
  const stats = tab === 'Resultados'
  const b = useBoard(stats ? period.from : day, stats ? period.to : null)
  const sale = params.get('pedido')
  const selected = b.data?.jobs.find((j) => j.id === sale)
  const go = (t) => {
    set(t)
    if(params.has('solicitud')&&t!=='Solicitudes')setParams({}, {replace:true})
    b.setError('')
  }
  const open = (id) => {
    b.setError('')
    setParams(id ? { pedido: id } : {}, { replace: true })
  }
  return (
    <section className="lg lg-admin lg-stack">
      <div className="lg-between">
        <div>
          <h1>Logística</h1>
          <small>{b.data ? 'Actualizado a las ' + clock(b.data.now) : 'Camaraza'}</small>
        </div>
        <div className="lg-row">
          {!stats && (
            <input
              type="date"
              aria-label="Fecha de operación"
              value={day}
              onChange={(e) => e.target.value && change(e.target.value)}
            />
          )}
          <Refresh b={b} />
          <FlexibleSale className="primary" label="+ Venta rápida" onSaved={b.refresh} />
          <button onClick={() => go('Planificar rutas')}>
            Planificar rutas <ArrowRight size={16} />
          </button>
        </div>
      </div>
      <nav className="lg-tabs" aria-label="Logística">
        {tabs.map((t) => (
          <button aria-pressed={tab === t} key={t} onClick={() => go(t)}>
            {t}
          </button>
        ))}
      </nav>
      {stats && (
        <div className="lg-tools">
          <button onClick={()=>setPeriod(operationRange('today'))}>Hoy</button>
          <button onClick={() => setPeriod(operationRange('this_week'))}>Esta semana</button>
          <button onClick={() => setPeriod(operationRange('last_week'))}>Semana anterior</button>
          {['from', 'to'].map((k) => (
            <label key={k}>
              {k === 'from' ? 'Desde' : 'Hasta'}
              <input
                type="date"
                value={period[k]}
                onChange={(e) => {
                  if (e.target.value) setPeriod({ ...period, [k]: e.target.value })
                }}
              />
            </label>
          ))}
        </div>
      )}
      {!selected && <Feedback b={b} />}
      {b.data &&
        tab === 'Entregas' &&
        (!b.data.zones.some((z) => z.active) || !b.data.drivers.some((d) => d.active)) && (
          <div className="lg-between lg-soft">
            <div>
              <strong>Prepará el primer reparto</strong>
              <small>Habilitá las ciudades con sus tarifas y elegí quién va a repartir.</small>
            </div>
            <div className="lg-row">
              {!b.data.zones.some((z) => z.active) && (
                <button onClick={() => go('Zonas y tarifas')}>Configurar tarifas</button>
              )}
              {!b.data.drivers.some((d) => d.active) && (
                <button onClick={() => go('Repartidores')}>Agregar repartidor</button>
              )}
            </div>
          </div>
        )}
      {b.data && (
        <fieldset disabled={b.busy}>
          {stats ? (
            <Results b={{ ...b, end: period.to }} />
          ) : tab === 'Zonas y tarifas' ? (
            <div className="lg-stack"><Zones b={b}/><RateEditor b={b}/></div>
          ) : tab==='Solicitudes'?(<Proposals admin selected={params.get('solicitud')} b={b}/>
          ) : ['Planificar rutas', 'Rendiciones', 'Repartidores'].includes(tab) ? (
            <div className="lg-stack">{tab==='Rendiciones'&&<CourierMoney admin/>}<Routes {...{ b, day, open, tab }} /></div>
          ) : (
            <Desk key={tab} {...{ tab, b, open, go, day }} />
          )}
          {sale && !selected && (
            <p className="lg-alert">
              El pedido no figura entre los envíos abiertos o de la fecha elegida.{' '}
              <button onClick={() => open()}>Cerrar</button>
            </p>
          )}
        </fieldset>
      )}
      {selected && (
        <Sheet title={code(selected.number)} b={b} close={() => open()}>
          <AdminStop key={selected.id} j={selected} b={b} />
        </Sheet>
      )}
    </section>
  )
}
