import { Link, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { formatDatePy } from '../lib/dateUtils'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { humanActivity, orderStatusMeta } from '../lib/resellerDisplay'
import { orderCode } from '../lib/operationDates'
import './operationUX.css'

export function CompactPageHeader({ profile, title = 'Inicio', subtitle, action }) {
  const initials = profile?.full_name?.trim().split(/\s+/).slice(0,2).map(word => word[0]).join('').toUpperCase()
  return (
    <header className="rx-header">
      {initials && <div className="rx-avatar" aria-hidden="true">{initials}</div>}
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
        {profile?.reseller_code && <span>{profile.reseller_code}</span>}
      </div>
      {action}
    </header>
  )
}

export function CompactMetricCard({ label, value, hint, featured = false }) {
  return (
    <article className={`rx-metric ${featured ? 'featured' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <p>{hint}</p>}
    </article>
  )
}

export function StatusDot({ status }) {
  const meta = orderStatusMeta(status)
  return <span className={`rx-status-dot tone-${meta.tone}`} aria-label={meta.label} />
}

export function StatusBadge({ status }) {
  const meta = orderStatusMeta(status)
  const label = ({ confirmed: 'Coordinado', out_for_delivery: 'En camino', delivered_paid: 'Entregado' })[status] || meta.label
  return <span className={`rx-status-badge tone-${meta.tone}`}><StatusDot status={status} />{label}</span>
}

export function OrderListItem({ sale, to, tracking, personal }) {
  const {pathname,search} = useLocation()
  const target = to || `/panel/ventas/${sale.id}`
  return (
    <Link className="rx-order-row" to={target} state={{from:pathname+search}}>
      <img width="68" height="68" src={getDisplayImageUrl(sale.main_image_url,{width:160,height:160,resize:'contain'})} alt="" loading="lazy" onError={imageFallback}/>
      <div className="rx-order-copy">
        <small>{orderCode(sale)} · {formatDatePy(sale.operation_date || sale.created_at)}</small>
        <h2>{sale.product_name_snapshot}</h2>
        <p>{sale.customer_name || 'Cliente'} {sale.customer_phone_masked}</p>
      </div>
      {tracking && (tracking.hold || (sale.status==='confirmed' && !tracking.confirmed)) ? <span className="rx-status-badge">{tracking.hold?'En revisión':'Por confirmar'}</span> : <StatusBadge status={sale.status} />}
      <div className="rx-order-value">
        <strong>{formatGs(sale.total_collected ?? sale.product_sale_price)}</strong>
        {personal?<small>Ganancia por cuenta propia</small>:<small>Comisión · {formatGs(sale.reseller_commission)}</small>}
      </div>
      <ChevronRight size={18} aria-hidden="true"/>
    </Link>
  )
}

export function SettingsRow({ icon: Icon, label, detail, to, onClick, danger = false }) {
  const content = (
    <>
      {Icon && <Icon size={18} />}
      <span><strong>{label}</strong>{detail && <small>{detail}</small>}</span>
      {(to || onClick) && <ChevronRight size={17} />}
    </>
  )
  if (to) return <Link className={`rx-settings-row ${danger ? 'danger' : ''}`} to={to}>{content}</Link>
  if (onClick) return <button className={`rx-settings-row ${danger ? 'danger' : ''}`} type="button" onClick={onClick}>{content}</button>
  return <div className={`rx-settings-row ${danger ? 'danger' : ''}`}>{content}</div>
}

export function SegmentedTabs({ value, onChange, tabs }) {
  return (
    <div className="rx-tabs" role="group" aria-label="Sección de progreso">
      {tabs.map((tab) => (
        <button key={tab.value} type="button" aria-pressed={value === tab.value} className={value === tab.value ? 'active' : ''} onClick={() => onChange(tab.value)}>
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function ActivityListItem({ item }) {
  const display = humanActivity(item)
  return (
    <article className="rx-activity-row">
      <span className="rx-activity-mark" />
      <div>
        <strong>{display.title}</strong>
        {display.detail && <p>{display.detail}</p>}
        <small>{formatDatePy(item.created_at || item.date, { dateStyle: 'short', timeStyle: 'short' })}</small>
      </div>
      {display.amount && <b>{typeof display.amount === 'number' ? formatGs(display.amount) : display.amount}</b>}
    </article>
  )
}

export function OrderTimeline({ sale }) {
  const statusOrder = ['pending_contact', 'confirmed', 'preparing', 'out_for_delivery', 'delivered_paid']
  if (!statusOrder.includes(sale.status)) return <StatusBadge status={sale.status}/>
  const currentIndex = statusOrder.indexOf(sale?.status)
  const dates = {
    pending_contact: sale?.created_at,
    confirmed: sale?.confirmed_at,
    out_for_delivery: sale?.dispatched_at,
    delivered_paid: sale?.delivered_at
  }

  return (
    <div className="rx-timeline">
      {statusOrder.map((status, index) => {
        const meta = orderStatusMeta(status)
        const complete = currentIndex >= index
        return (
          <div className={complete ? 'complete' : ''} key={status}>
            <span className={`rx-status-dot tone-${meta.tone}`} />
            <strong>{meta.label}</strong>
            {dates[status] && <small>{formatDatePy(dates[status], { dateStyle: 'short', timeStyle: 'short' })}</small>}
          </div>
        )
      })}
    </div>
  )
}
