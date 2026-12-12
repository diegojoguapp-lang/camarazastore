import { CheckCircle2, Package } from 'lucide-react'
import { dailyUnitGoal, dailyUnitProgress } from '../../lib/dailyUnits'
import { formatDatePy } from '../../lib/dateUtils'
import './dailyUnitGoal.css'

export function DailyUnitGoal({ units, day, future = false }) {
  const progress = dailyUnitProgress(units)
  const achieved = progress?.missing === 0
  const Icon = achieved ? CheckCircle2 : Package
  const date = formatDatePy(day, { day: 'numeric', month: 'short' })
  const status = !progress ? (future ? 'Día por venir' : 'Sin datos de ventas')
    : progress.missing ? (progress.missing === 1 ? 'Falta 1 unidad' : 'Faltan ' + progress.missing + ' unidades')
    : progress.extra ? 'Meta superada por ' + progress.extra + (progress.extra === 1 ? ' unidad' : ' unidades')
    : 'Meta cumplida'
  return <article className={'unit-goal' + (achieved ? ' achieved' : '')} aria-label={'Meta diaria de productos del ' + date}>
    <div className="unit-line">
      <span><Icon size={16} aria-hidden="true"/> Meta diaria · {date}</span>
      <strong>{progress?.sold ?? '—'} / {dailyUnitGoal} unidades</strong>
    </div>
    <div className="unit-track" role={progress ? 'meter' : undefined}
      aria-label="Unidades entregadas y cobradas" aria-valuemin={progress ? 0 : undefined}
      aria-valuemax={progress ? dailyUnitGoal : undefined} aria-valuenow={progress?.filled}
      aria-valuetext={progress ? progress.sold + ' de ' + dailyUnitGoal + ' unidades' : undefined}>
      {Array.from({length: dailyUnitGoal}, (_,i) =>
        <i key={i} aria-hidden="true" className={i < progress?.filled ? 'sold' : ''}/>)}
    </div>
    <div className="unit-line unit-footer">
      <span>{status}</span>{progress && <b>{progress.percent} %</b>}
    </div>
  </article>
}
