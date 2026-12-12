import { useEffect, useState } from 'react'
import { CompactMetricCard } from '../../components/ResellerUX'
import { ProgressBar } from '../../components/design'
import { getMyPerformance } from '../../lib/resellerExperienceApi'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'

export function PanelPerformance() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    try {
      setLoading(true)
      setError('')
      setData(await getMyPerformance())
    } catch (err) {
      setError(err.message || 'No se pudo cargar tu rendimiento.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const weeks = data?.weeks || []
  const maxSales = Math.max(...weeks.map((week) => Number(week.sales || 0)), 1)

  if (error) return <div className="error-box" role="alert">{error} <button onClick={load}>Reintentar</button></div>
  if (loading || !data) return <p role="status">Cargando el resumen…</p>
  return <>
    <section className="rx-metric-grid">
      <CompactMetricCard label="Comisión generada" value={formatGs(data.generated_commission)} featured />
      <CompactMetricCard label="Disponible" value={formatGs(data.pending_commission)}/>
      <CompactMetricCard label="En liquidación" value={formatGs(data.liquidating_commission)}/>
      <CompactMetricCard label="Cobrado" value={formatGs(data.paid_commission)}/>
    </section>
    <div className="rx-pair">
      <section className="rx-section">
        <h2>Ventas por semana</h2>
        {weeks.length > 0 ? weeks.map(week=><div className="rx-week-line" key={week.week_start}>
          <small>Desde el {formatDatePy(week.week_start)}</small>
          <strong>{week.sales === 1 ? '1 venta' : week.sales+' ventas'} · {formatGs(week.commission)}</strong>
          <ProgressBar value={week.sales} max={maxSales}/>
        </div>) : <p>Tus ventas entregadas aparecerán acá.</p>}
      </section>
      <section className="rx-section">
        <h2>Tu historial</h2>
        <div className="rx-info-list">
          {[
            ['Pedidos totales',data.total_sales || 0],['Últimos 7 días',data.sales_last_7_days || 0],
            ['Últimos 30 días',data.sales_last_30_days || 0],['Entregas exitosas',(data.success_rate || 0)+' %'],
            ['Cancelados o fallidos',data.cancelled_or_failed || 0],['Comisión promedio',formatGs(data.average_commission)],
            ['Producto más vendido',data.top_product || '—'],['Mejor semana',data.best_week_sales === 1 ? '1 venta' : (data.best_week_sales || 0)+' ventas'],
            ['Semanas seguidas con ventas',data.current_sales_week_streak || 0],
            ['Primera venta',formatDatePy(data.first_sale_at)],['Última venta',formatDatePy(data.last_sale_at)]
          ].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}
        </div>
      </section>
    </div>
  </>
}
