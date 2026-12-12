import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { CompactPageHeader, SegmentedTabs } from '../../components/ResellerUX'
import { getMyGoals, updateMyGoals } from '../../lib/resellerExperienceApi'
import { getMySalesSummary } from '../../lib/resellerSalesApi'
import { formatGs } from '../../lib/utils'
import { ProgressBar } from '../../components/design'
import { PanelPerformance } from './PanelPerformance'
import { PanelAchievements } from './PanelAchievements'

const tabs = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'objetivos', label: 'Objetivos' },
  { value: 'logros', label: 'Logros' }
]

export function PanelProgress() {
  const [params,setParams] = useSearchParams()
  const tab = tabs.find(item=>item.value===params.get('seccion'))?.value || 'resumen'
  return <ResellerPanelLayout><div className="rx-page">
    <CompactPageHeader title="Mi progreso" />
    <SegmentedTabs tabs={tabs} value={tab} onChange={seccion=>setParams({seccion})}/>
    {tab==='resumen' && <PanelPerformance/>}
    {tab==='objetivos' && <WeeklyGoals/>}
    {tab==='logros' && <PanelAchievements/>}
  </div></ResellerPanelLayout>
}

function WeeklyGoals() {
  const [summary,setSummary] = useState(null)
  const [goals,setGoals] = useState(null)
  const [saving,setSaving] = useState(false)
  const [saved,setSaved] = useState(false)
  const [error,setError] = useState('')
  const [retry,setRetry] = useState(0)

  useEffect(()=>{
    let active = true
    setError('')
    Promise.all([getMySalesSummary(),getMyGoals()]).then(([result,settings])=>{
      if (!active) return
      setSummary(result)
      setGoals(settings)
    }).catch(()=>{ if (active) setError('No se pudieron cargar los objetivos.') })
    return ()=>{ active=false }
  },[retry])

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setSaved(false)
    setError('')
    try {
      const result = await updateMyGoals(goals)
      setGoals({...goals,...result})
      setSaved(true)
    } catch {
      setError('No se pudieron guardar tus objetivos. Volvé a intentarlo.')
    } finally {
      setSaving(false)
    }
  }

  function change(key,value) {
    setSaved(false)
    setGoals({...goals,[key]:value.replace(/\D/g,'')})
  }
  if (!goals) return error ? <p role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Reintentar</button></p> : <p role="status">Cargando objetivos…</p>
  const sales = Number(goals.weekly_sales_goal || 0)
  const amount = Number(goals.weekly_commission_goal || 0)
  return <form className="rx-section rx-form" onSubmit={save}>
    <h2>Objetivos de esta semana</h2>
    <div className="rx-pair">
      <div className="rx-goal-line">
        <label>Meta de ventas<input inputMode="numeric" required maxLength={7} disabled={saving} value={goals.weekly_sales_goal ?? ''} onChange={e=>change('weekly_sales_goal',e.target.value)}/></label>
        <span>{summary.currentPeriodDeliveredSales} de {sales} entregadas</span>
        {sales > 0 && <ProgressBar value={summary.currentPeriodDeliveredSales} max={sales}/>}
      </div>
      <div className="rx-goal-line">
        <label>Meta de comisión en Gs.<input inputMode="numeric" required maxLength={17} disabled={saving} value={goals.weekly_commission_goal === '' ? '' : amount.toLocaleString('es-PY')} onChange={e=>change('weekly_commission_goal',e.target.value)}/></label>
        <span>{formatGs(summary.currentPeriodCommission)} de {formatGs(amount)}</span>
        {amount > 0 && <ProgressBar value={summary.currentPeriodCommission} max={amount}/>}
      </div>
    </div>
    {error && <p className="error-box" role="alert">{error}</p>}
    {saved && <p role="status">Objetivos guardados.</p>}
    <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar objetivos'}</button>
  </form>
}
