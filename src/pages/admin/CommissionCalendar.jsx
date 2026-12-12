import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { businessDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'

export function CommissionCalendar({onSaved}) {
  const [open,setOpen] = useState(false)
  const [dates,setDates] = useState([])
  const [monday,setMonday] = useState('')
  const [mode,setMode] = useState('holiday')
  const [reference,setReference] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const [version,setVersion] = useState(0)
  const today = businessDate()
  useEffect(() => {
    if (!open) return
    let active = true
    supabase.from('commission_calendar_exceptions').select('monday,holiday,reference')
      .gte('monday',today).order('monday').then(({data,error}) => {
        if (!active) return
        if (error) setError(error.message)
        else setDates(data || [])
      })
    return () => { active = false }
  },[open,today,version])

  async function save(event) {
    event.preventDefault()
    if (busy) return
    setError(''); setNotice('')
    if (new Date(monday + 'T12:00:00Z').getUTCDay() !== 1) {
      setError('Seleccioná un lunes.'); return
    }
    setBusy(true)
    try {
      const {error} = await supabase.rpc('admin_set_commission_calendar', {
        p_monday:monday, p_holiday:mode === 'default' ? null : mode === 'holiday', p_reference:reference.trim()
      })
      if (error) throw error
      setNotice('Calendario guardado. Se actualizaron los lotes abiertos de esa semana.')
      setVersion(value => value + 1)
      onSaved?.()
      setReference('')
    } catch (reason) { setError(reason.message) }
    finally { setBusy(false) }
  }

  return <details className="desk-disclosure" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Calendario de pagos y feriados</summary>
    <p>La semana cierra el domingo. El pago corresponde al lunes siguiente de 10:00 a 17:00, o al martes cuando ese lunes es feriado nacional. Los feriados de fecha fija se aplican automáticamente.</p>
    {open && <>
      <form onSubmit={save} className="desk-filters">
        <label>Lunes afectado<input type="date" required min={today} value={monday} onChange={e=>setMonday(e.target.value)}/></label>
        <label>Calendario<select value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="holiday">Feriado · pagar el martes</option><option value="working">Hábil · pagar el lunes</option>
          <option value="default">Restablecer calendario nacional</option>
        </select></label>
        {mode !== 'default' && <label>Decreto o referencia<input required maxLength={180} value={reference} onChange={e=>setReference(e.target.value)}/></label>}
        <button className="secondary-button" disabled={busy}>{busy ? 'Guardando…' : 'Guardar fecha'}</button>
      </form>
      {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
      {dates.length > 0 && <ul>{dates.map(day=><li key={day.monday}>{formatDatePy(day.monday)} · {day.holiday ? 'Feriado' : 'Hábil'} · {day.reference}</li>)}</ul>}
    </>}
  </details>
}
