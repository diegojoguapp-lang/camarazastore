import {CourierMoney} from './CourierMoney'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, LogOut } from 'lucide-react'
import { signOut } from '../lib/roles'
import { businessDate,shiftDate } from '../lib/operationDates'
import { byRoute, cashDue, clock, code, dayLabel, done, money, range, reconcile, total } from './model'
import { Feedback, Refresh, Scan, useBoard } from './ui'
import { MapLinks, Row, Totals } from './Routes'
import { Stop } from './Stop'

function Trip({ b, r, open }) {
  const jobs = byRoute(b.data.jobs, r)
  const left = jobs.filter((j) => !done(j) && !j.failed)
  const ready = left.filter((j) => j.packaged)
  const loaded = ready.filter((j) => j.loaded)
  const failed = jobs.filter((j) => j.failed && !done(j))
  const completed = jobs.length - left.length - failed.length
  const t = reconcile(r, jobs)
  const now = Date.parse(b.data.now)
  const inTime = now >= Date.parse(r.departure) && now < Date.parse(r.finish)
  function read(s) {
    const j = left.find((a) => String(a.number) === s.toUpperCase().replace(/^(PED-)?0*/, ''))
    if (!j || !j.packaged || j.loaded)
      return b.setError(
        j?.loaded
          ? 'Ya verificaste este paquete.'
          : 'Revisá el código. El paquete debe estar preparado y asignado a tu ruta.',
      )
    b.act('load', { id: j.id, updated: j.updated, scan: s }, code(j.number) + ' verificado')
  }
  return (
    <>
      <section className="lg-box lg-stack">
        <div>
          <small>
            Ruta {r.code} · {dayLabel(businessDate(r.departure))} · {range(r)}
          </small>
          <h2>{r.label}</h2>
        </div>
        {r.closed ? (
          <p className="lg-alert green">Rendición confirmada · {completed} entregados</p>
        ) : r.started ? (
          <>
            <progress value={completed + failed.length} max={jobs.length || 1} />
            <p>
              {completed} entregados · {left.length} pendientes · {r.returned_count + failed.length} devoluciones
            </p>
          </>
        ) : (
          <>
            <p>
              Salida {clock(r.departure)} · {jobs.length} {jobs.length===1?'parada':'paradas'}
            </p>
            <p>
              Fondo para vuelto <strong>{r.funded ? money(r.funds) : 'Por confirmar'}</strong>
            </p>
            <p>
              Efectivo previsto {money(total(left, cashDue))} · Transferencias acreditadas {money(t.bank)}
            </p>
          </>
        )}
        {!r.closed && <MapLinks jobs={left} />}
      </section>
      {!r.closed && !r.started && left.length > 0 && (
        <section className="lg-box lg-stack">
          <h2>Revisar paquetes</h2>
          <p>
            {loaded.length} de {ready.length} preparados verificados
          </p>
          {ready.length > loaded.length && <Scan label="Escaneá la etiqueta" onScan={read} />}
          {left.length > ready.length && (
            <p className="lg-alert amber">
              {left.length - ready.length} sin preparar. Quedarán en el local al salir.
            </p>
          )}
          <form
            className="lg-stack"
            onSubmit={(e) => {
              e.preventDefault()
              b.act('start', { route: r.id, updated: r.updated, received: true }, 'Recorrido iniciado')
            }}
          >
            <label className="lg-check">
              <input required type="checkbox" />
              Revisé la carga y recibí el fondo {r.funded && 'de ' + money(r.funds)}.
            </label>
            <button
              className="primary"
              disabled={!inTime || !r.funded || !ready.length || ready.length !== loaded.length}
            >
              Iniciar recorrido
            </button>
            {!inTime && <small>Horario de salida {range(r)}. Si venció, avisá al local.</small>}
          </form>
        </section>
      )}
      {r.started && left.length > 0 && (
        <button className="primary" onClick={() => open(left[0].id)}>
          Siguiente parada · {left[0].name}
        </button>
      )}
      {r.started && !left.length && !r.closed && (
        <div className="lg-box lg-stack">
          <h2>Regresá al local</h2>
          <p>Entregá el efectivo y los paquetes pendientes a administración.</p>
          {failed.map((j) => (
            <strong key={j.id}>
              {code(j.number)} · {j.name}
            </strong>
          ))}
          <ExternalLocal />
        </div>
      )}
      {(r.started || r.closed) && <Totals {...{ r, jobs }} />}
      {!!jobs.length && (
        <section className="lg-box">
          <h2>Orden de entrega</h2>
          <div className="lg-list">
            {jobs.map((j, i) => (
              <Row key={j.id} j={j} b={b} index={i + 1} open={open} />
            ))}
          </div>
        </section>
      )}
    </>
  )
}
function ExternalLocal() {
  return (
    <a
      className="lg-btn"
      href="https://www.google.com/maps/dir/?api=1&destination=-25.3430061,-57.5174325"
      target="_blank"
      rel="noreferrer"
    >
      Volver a Camaraza
    </a>
  )
}
export function Driver({ profile }) {
  const [params, setParams] = useSearchParams()
  const [day, setDay] = useState(()=>params.get('fecha')||businessDate())
  const [view,show]=useState('Mi ruta')
  const [future,setFuture]=useState(false)
  const b = useBoard(day)
  const [receipt, save] = useState(null)
  const id = params.get('ruta')
  const today=businessDate(b.data?.now||new Date()),tomorrow=shiftDate(today,1)
  const routes=b.data?.routes||[]
  const selected=routes.find(a=>a.id===id)
  const date=selected?businessDate(selected.departure):day
  const visible=routes.filter(a=>future?businessDate(a.departure)>tomorrow:businessDate(a.departure)===date)
  const r=selected||(!id&&visible[0])
  function selectDate(d,more=false){setFuture(more);setDay(d);setParams({fecha:d});save(null)}
  const count=(d,i)=>routes.filter(a=>i===2?businessDate(a.departure)>tomorrow:businessDate(a.departure)===d).reduce((n,a)=>n+byRoute(b.data.jobs,a).length,0)
  const jobs = r ? byRoute(b.data.jobs, r) : []
  const j = jobs.find((a) => a.id === params.get('pedido'))
  const next = jobs.find((a) => !done(a) && !a.failed)
  function open(target) {
    save(null)
    b.setError('')
    setParams({ ruta: r.id, fecha:businessDate(r.departure), ...(target ? { pedido: target } : {}) }, { replace: !!params.get('pedido') })
    window.scrollTo({ top: 0 })
  }
  return (
    <main className="lg lg-driver">
      <header className="lg-between">
        <strong>Camaraza.</strong>
        <div className="lg-row">
          <small>{profile.full_name}</small>
          <Refresh b={b} />
          <button
            aria-label="Cerrar sesión"
            className="lg-icon"
            onClick={async () => {
              await signOut()
              location.replace('/login')
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </header>
      <nav className="lg-tabs">{['Mi ruta','Mis ganancias','Rendición'].map(t=><button key={t} aria-pressed={view===t} onClick={()=>show(t)}>{t}</button>)}</nav>
      {view!=='Mi ruta'&&<CourierMoney key={view} cash={view==='Rendición'}/>}
      {view==='Mi ruta'&&<Feedback b={b} />}
      {view==='Mi ruta'&&b.data && (
        <fieldset disabled={b.busy} className="lg-stack">
          {j ? (
            <>
              <div className="lg-between">
                <button onClick={() => open()}>
                  <ArrowLeft size={16} />
                  Mi ruta
                </button>
                <strong>
                  {code(j.number)} · {j.position}/{jobs.length}
                </strong>
              </div>
              {receipt?.id === j.id && done(j) ? (
                <div className="lg-box lg-stack">
                  <CheckCircle2 color="#087455" size={38} />
                  <h2>Entrega completada</h2>
                  <p>
                    {j.name} · {clock(j.delivered)}
                  </p>
                  {!!receipt.cash && (
                    <>
                      <p>
                        Recibido {money(receipt.amount)} · Vuelto {money(receipt.amount - receipt.cash)}
                      </p>
                      <strong>Cobro en efectivo {money(receipt.cash)}</strong>
                    </>
                  )}
                  {next && (
                    <button className="primary" onClick={() => open(next.id)}>
                      Siguiente parada · {next.name}
                    </button>
                  )}
                  <button onClick={() => open()}>Ver resumen de ruta</button>
                </div>
              ) : (
                <div className="lg-box">
                  <Stop
                    key={j.id}
                    {...{ b, j, r }}
                    onComplete={(job, amount) => {
                      save({ id: job.id, cash: cashDue(job), amount })
                      window.scrollTo({ top: 0 })
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="lg-between">
                <h1>Mi ruta</h1>
                <input
                  type="date"
                  aria-label="Fecha del recorrido"
                  value={date}
                  onChange={(e) => {
                    if (e.target.value) {
                      selectDate(e.target.value)
                    }
                  }}
                />
              </div>
              <div className="lg-tabs">{['Hoy','Mañana','Próximos'].map((label,i)=>{const d=shiftDate(today,i);return <button key={label} aria-pressed={i===2?future:!future&&d===date} onClick={()=>selectDate(d,i===2)}>{label} · {count(d,i)}</button>})}</div>
              {future&&visible.map(a=><button key={a.id} onClick={()=>{setFuture(false);setParams({ruta:a.id,fecha:businessDate(a.departure)})}}>{dayLabel(businessDate(a.departure))} · {a.code} · {byRoute(b.data.jobs,a).length} pedidos</button>)}
              {visible.length > 1 && (
                <select
                  aria-label="Elegir ruta"
                  value={r?.id || ''}
                  onChange={(e) => setParams({ ruta: e.target.value,fecha:date })}
                >
                  <option value="">Elegí una ruta</option>
                  {visible.map((a) => (
                    <option key={a.id} value={a.id}>
                      {dayLabel(businessDate(a.departure))} · {a.code} · {a.label} · {range(a)}
                    </option>
                  ))}
                </select>
              )}
              {r ? (
                <Trip key={r.id} {...{ b, r, open }} />
              ) : (
                <div className="lg-empty">
                  {id
                    ? 'La ruta no está disponible para tu cuenta en esta fecha.'
                    : 'No hay rutas asignadas para este período.'}
                  {id && <button onClick={() => setParams({})}>Ver mis rutas</button>}
                </div>
              )}
            </>
          )}
        </fieldset>
      )}
    </main>
  )
}
