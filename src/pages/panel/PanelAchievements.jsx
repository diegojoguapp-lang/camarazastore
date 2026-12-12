import { useEffect, useState } from 'react'
import { LockKeyhole, Trophy } from 'lucide-react'
import { achievementMeta } from '../../lib/resellerDisplay'
import { ProgressBar } from '../../components/design'
import { getMyAchievements } from '../../lib/resellerExperienceApi'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'

function displayValue(key, value) {
  if (key.includes('commission')) return formatGs(value)
  return Number(value || 0)
}

export function PanelAchievements() {
  const [achievements, setAchievements] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    try {
      setLoading(true)
      setError('')
      setAchievements(await getMyAchievements())
    } catch (err) {
      setError(err.message || 'No se pudieron cargar tus logros.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  if (error) return <div className="error-box" role="alert">{error} <button onClick={load}>Reintentar</button></div>
  if (loading) return <p role="status">Cargando logros…</p>
  if (!achievements.length) return <p className="rx-empty">Tu primer logro se desbloquea al completar una venta.</p>
  return <section>
    <div className="rx-section-head"><h2>{achievements.filter(item=>item.unlocked_at).length} de {achievements.length} logros</h2></div>
    <div className="rx-achievement-list">
      {achievements.map(item=>{
        const meta = achievementMeta(item.achievement_key)
        const unlocked = Boolean(item.unlocked_at)
        return <article className={unlocked ? 'rx-achievement unlocked' : 'rx-achievement'} key={item.achievement_key}>
          <span>{unlocked ? <Trophy size={21}/> : <LockKeyhole size={20}/>}</span>
          <div>
            <strong>{item.title || meta.title}</strong>
            <p>{item.description || meta.description}</p>
            <ProgressBar value={unlocked ? item.target_value || 1 : item.current_value || 0} max={item.target_value || 1}/>
            <small>{unlocked ? 'Conseguido el '+formatDatePy(item.unlocked_at) :
              displayValue(item.achievement_key,item.current_value)+' de '+displayValue(item.achievement_key,item.target_value)}</small>
          </div>
        </article>
      })}
    </div>
  </section>
}
