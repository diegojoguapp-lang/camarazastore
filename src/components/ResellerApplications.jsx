import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { sendResellerApplication } from '../lib/resellerApplications'

const pageSize = 20
const dateFormat = new Intl.DateTimeFormat('es-PY', { dateStyle: 'medium', timeZone: 'America/Asuncion' })

function approvalMessage(row) {
  const text = 'Hola, ' + row.full_name + '. Tu cuenta de Camaraza Reventa ya está aprobada. Ingresá con tu correo y la contraseña que elegiste en https://camarazareventa.com/login'
  return 'https://wa.me/' + row.whatsapp + '?text=' + encodeURIComponent(text)
}

export function ResellerApplications() {
  const [approved, setApproved] = useState(false)
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [actionError, setActionError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    let current = true
    async function load() {
      setLoading(true)
      setLoadError(false)
      try {
        const table = supabase.from('reseller_applications').select('id,full_name,city,age,whatsapp,email,experienced,source,motivation,sales_channel,submitted_at,approved_at')
        const query = approved ? table.not('approved_at', 'is', null) : table.is('approved_at', null)
        const { data, error } = await query.order(approved ? 'approved_at' : 'submitted_at', { ascending: !approved }).order('id').range(page * pageSize, (page + 1) * pageSize)
        if (error) throw error
        if (current) {
          setRows(data)
          if (!data.length && page > 0) setPage(page - 1)
        }
      } catch {
        if (current) setLoadError(true)
      } finally {
        if (current) setLoading(false)
      }
    }
    load()
    return () => { current = false }
  }, [approved, page, revision])

  async function approve(row) {
    if (busyId) return
    setBusyId(row.id)
    setActionError('')
    try {
      await sendResellerApplication({ action: 'approve', id: row.id })
      setNotice(row)
      setRevision(n => n + 1)
    } catch (reason) { setActionError(reason.message) }
    finally { setBusyId('') }
  }

  return <section className="reseller-applications" aria-label="Solicitudes de ingreso">
    <div className="application-filters" aria-label="Estado de las solicitudes">
      {['Pendientes', 'Aprobadas'].map((label, i) => <button type="button" key={label} aria-pressed={approved === Boolean(i)} onClick={() => {
        setApproved(Boolean(i)); setPage(0); setActionError('')
      }}>{label}</button>)}
    </div>
    {notice && <div className="application-notice"><span role="status">Cuenta de {notice.full_name} aprobada.</span> <a className="secondary-button" href={approvalMessage(notice)} target="_blank" rel="noreferrer">Avisar por WhatsApp</a></div>}
    {actionError && <p role="alert">{actionError}</p>}
    {loading ? <p role="status">Cargando solicitudes…</p> : loadError ?
      <p role="alert">No se pudieron cargar las solicitudes. <button type="button" onClick={() => setRevision(n => n + 1)}>Reintentar</button></p> :
      rows.length === 0 ? <p>No hay solicitudes {approved ? 'aprobadas' : 'pendientes'}.</p> :
        <div>{rows.slice(0, pageSize).map(row => <details key={row.id}>
          <summary><strong>{row.full_name}</strong><span>{row.city} · {dateFormat.format(new Date(row.submitted_at))}</span></summary>
          <dl>
            <dt>Correo</dt><dd>{row.email}</dd>
            <dt>WhatsApp</dt><dd><a href={'https://wa.me/' + row.whatsapp} target="_blank" rel="noreferrer">+{row.whatsapp}</a></dd>
            <dt>Edad</dt><dd>{row.age}</dd>
            <dt>Vendió por comisión</dt><dd>{row.experienced ? 'Sí' : 'No'}</dd>
            <dt>Cómo nos conoció</dt><dd>{row.source}</dd>
            <dt>Por qué quiere revender</dt><dd>{row.motivation}</dd>
            {row.sales_channel && <><dt>Dónde piensa vender</dt><dd>{row.sales_channel}</dd></>}
          </dl>
          {row.approved_at ? <a className="secondary-button" href={approvalMessage(row)} target="_blank" rel="noreferrer">Avisar por WhatsApp</a> :
            <><p>Verificá con la persona su correo y WhatsApp antes de habilitar el acceso.</p><button type="button" className="primary-button" disabled={Boolean(busyId)} onClick={() => approve(row)}>{busyId === row.id ? 'Aprobando…' : 'Aprobar cuenta'}</button></>}
        </details>)}</div>}
    {!loading && !loadError && (page > 0 || rows.length > pageSize) && <div className="application-filters">
      <button disabled={!page} onClick={() => setPage(n => n - 1)}>Anterior</button><button disabled={rows.length <= pageSize} onClick={() => setPage(n => n + 1)}>Siguiente</button>
    </div>}
  </section>
}
