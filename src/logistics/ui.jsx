import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, MapPin, RefreshCw, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { CountScanner } from '../pages/admin/CountScanner'
import { getDisplayImageUrl, imageFallback } from '../lib/utils'
import { clock, coordinates, dayLabel, mapsUrl, money, total } from './model'
import './logistics.css'

export function useBoard(day = null, end = null, sale = null) {
  const [snapshot, setSnapshot] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const seq = useRef({ id: 0 }).current
  const key = [day, end, sale].join('/')
  const refresh = useCallback(async () => {
    const id = ++seq.id
    try {
      const { data, error } = await supabase.rpc('delivery_board', { p_day: day, p_end: end, p_sale: sale })
      if (error) throw error
      for (const k of ['routes', 'drivers', 'banks', 'categories', 'jobs', 'zones','proposals','pickupQueue','accounts','rates','earnings']) data[k] ??= []
      for (const j of data.jobs) {
        j.items ??= []
        j.history ??= []
      }
      if (seq.id === id) setSnapshot({ data, key })
    } catch (e) {
      if (seq.id === id) setError(e.message || 'Sin conexión. Actualizá para continuar.')
    }
  }, [day, end, sale, key, seq])
  useEffect(() => {
    refresh()
    const update = () => {
      if (!document.hidden && !writing.current) refresh()
    }
    const id = setInterval(update, 30000)
    window.addEventListener('focus', update)
    return () => {
      seq.id++
      clearInterval(id)
      window.removeEventListener('focus', update)
    }
  }, [refresh, seq])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 3500)
    return () => clearTimeout(t)
  }, [notice])
  async function act(action, data, msg = 'Cambio guardado') {
    if (writing.current) return false
    setError('')
    setNotice('')
    writing.current = true
    setBusy(true)
    try {
      const res = await supabase.rpc('delivery_action', { p_action: action, p_data: data })
      if (res.error) throw res.error
      setNotice(msg)
      await refresh()
      return res.data || true
    } catch (e) {
      setError(e.message || 'Revisá la conexión y actualizá antes de volver a intentar.')
      await refresh()
      return false
    } finally {
      setBusy(false)
      writing.current = false
    }
  }
  return { data: snapshot?.key === key ? snapshot.data : null, error, setError, notice, busy, act, refresh }
}
export function Feedback({ b }) {
  return (
    <>
      {!b.data && !b.error && (
        <p className="lg-empty" role="status">
          Cargando…
        </p>
      )}
      {b.error ? (
        <div className="lg-toast red" role="alert">
          {b.error}
          <button
            type="button"
            onClick={() => {
              b.setError('')
              b.refresh()
            }}
          >
            <RefreshCw size={16} /> Actualizar
          </button>
        </div>
      ) : (
        (b.notice || b.busy) && (
          <div className="lg-toast" role="status">
            {b.busy ? 'Guardando…' : b.notice}
          </div>
        )
      )}
    </>
  )
}
export function Refresh({ b }) {
  return (
    <button
      type="button"
      className="lg-icon"
      aria-label="Actualizar datos"
      title="Actualizar datos"
      onClick={() => {
        b.setError('')
        b.refresh()
      }}
    >
      <RefreshCw size={18} />
    </button>
  )
}
export function Money({ label, value, onChange, ...props }) {
  return (
    <label>
      {label}
      <input
        type="text"
        placeholder="0"
        inputMode="numeric"
        autoComplete="off"
        {...props}
        value={value == null || value === '' ? '' : Number(value).toLocaleString('es-PY')}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, 12)
          onChange(digits === '' ? '' : Number(digits))
        }}
      />
    </label>
  )
}
export function External({ href, children, ...props }) {
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="lg-btn" {...props}>
      {children}
    </a>
  ) : (
    <button type="button" disabled>
      {children}
    </button>
  )
}
export function MapField({ value, onChange, required = true }) {
  const [tip, setTip] = useState('')
  const url = mapsUrl(value)
  const pin = coordinates(url)
  function change(v) {
    const pasted = v.match(/https?:\/\/\S+/i)?.[0]
    onChange(mapsUrl(pasted) || v)
    setTip('')
  }
  return (
    <div className="lg-stack">
      <label>
        Enlace de Google Maps
        <div className="lg-row lg-nowrap">
          <input
            required={required}
            value={value || ''}
            placeholder="Pegá el enlace de ubicación"
            type="url"
            onChange={(e) => change(e.target.value)}
          />
          <button
            type="button"
            onClick={async () => {
              try {
                change(await navigator.clipboard.readText())
              } catch {
                setTip('Mantené presionado el campo y elegí Pegar.')
              }
            }}
          >
            Pegar
          </button>
        </div>
      </label>
      <small>{tip || 'En Google Maps tocá el punto, elegí Compartir y después Copiar enlace.'}</small>
      {value &&
        (!url ? (
          <p className="lg-alert red">Revisá el enlace de Google Maps.</p>
        ) : (
          <>
            {pin && (
              <iframe
                className="lg-map"
                title="Vista previa del destino"
                loading="lazy"
                referrerPolicy="no-referrer"
                src={'https://www.google.com/maps?q=' + pin.join(',') + '&z=16&output=embed'}
              />
            )}
            <External href={url}>
              <MapPin size={17} />
              Verificar ubicación en Maps
            </External>
          </>
        ))}
    </div>
  )
}
export function Photo({ url }) {
  return (
    <img
      alt=""
      loading="lazy"
      width="52"
      height="52"
      src={getDisplayImageUrl(url, { width: 120, height: 120 })}
      onError={imageFallback}
    />
  )
}
export function Contents({ j, children }) {
  return (
    <div className="lg-list">
      {j.items.map((i) => (
        <div key={i.id} className="lg-item">
          <Photo url={i.img} />
          <div className="lg-grow">
            <strong>
              {i.qty} × {i.name}
            </strong>
            <small>
              {i.sku} · {money(i.price)} c/u
            </small>
          </div>
          {children?.(i)}
        </div>
      ))}
      <div className="lg-between">
        <small>
          {total(j.items, (i) => i.qty)} {total(j.items, (i) => i.qty) === 1 ? 'unidad' : 'unidades'} · Envío{' '}
          {money(j.fee)}
        </small>
        <strong>{money(j.total)}</strong>
      </div>
    </div>
  )
}
export function Scan({ label, onScan }) {
  const [camera, setCamera] = useState(false)
  const [value, setValue] = useState('')
  function read(s) {
    setCamera(false)
    setValue('')
    onScan(s.trim())
  }
  return (
    <>
      <form
        className="lg-row lg-nowrap"
        onSubmit={(e) => {
          e.preventDefault()
          read(value)
        }}
      >
        <input
          aria-label={label}
          placeholder={label}
          required
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit">Validar</button>
        <button type="button" aria-label="Escanear con la cámara" onClick={() => setCamera(true)}>
          <Camera size={20} />
        </button>
      </form>
      {camera && <CountScanner onRead={read} onClose={() => setCamera(false)} />}
    </>
  )
}
const events = {
  requested: 'Pedido creado',
  schedule: 'Envío programado',
  quote: 'Propuesta Express',
  accept: 'Propuesta aceptada',
  assign: 'Asignado a ruta',
  eta: 'Hora estimada',
  sent: 'Aviso enviado',
  confirm: 'Cliente confirmado',
  pack: 'Preparado',
  load: 'Cargado',
  depart: 'Salida',
  credit: 'Transferencia acreditada',
  ask_bank: 'Solicitó verificar transferencia',
  issue: 'Intento fallido',
  received: 'Regresó al local',
  delivered: 'Entregado y cobrado',
  guide: 'Despachado',
  hold: 'En espera',
  request_change: 'Pidió un cambio',
  cancel: 'Cancelado',
  refund: 'Reintegro',
  arrive: 'Llegó al destino',
  call: 'Llamada',
}
export function History({ j }) {
  return (
    j.history.length > 0 && (
      <details>
        <summary>Historial del pedido</summary>
        <ol className="lg-timeline">
          {[...j.history].reverse().map((h, i) => (
            <li key={i}>
              <strong>{events[h.kind] || 'Actualización'}</strong>
              {h.note && ' · ' + h.note}
              <small>
                {dayLabel(new Date(new Date(h.at).getTime() - 10800000).toISOString())} · {clock(h.at)} {h.name}
              </small>
            </li>
          ))}
        </ol>
      </details>
    )
  )
}
export function Sheet({ title, children, close, b }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="lg-sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!b.busy) close()
      }}
    >
      <div className="lg-between lg-sheet-head">
        <h2>{title}</h2>
        <button type="button" className="lg-icon" aria-label="Cerrar" disabled={b.busy} onClick={close}>
          <X size={20} />
        </button>
      </div>
      <Feedback b={b} />
      <fieldset disabled={b.busy}>{children}</fieldset>
    </dialog>
  )
}
