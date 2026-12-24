import { useState } from 'react'
import { useManagedDelivery } from '../../logistics/useManagedDelivery'
import { FlexibleSale } from '../../components/FlexibleSale'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, CheckCircle2, CircleX, MessageCircle, Store, Truck } from 'lucide-react'
import { canCollectPickup } from '../../lib/businessOperations'
import { customerName, customerPhone, groups, matchesGroup, orderAmounts, orderCustomerLabel, orderGroup } from '../../lib/dailyOrders'
import { CancellationSummary, CancelOrderDialog } from './DailyCancellation'
import { formatDatePy } from '../../lib/dateUtils'
import { customerWhatsApp, orderCode } from '../../lib/operationDates'
import { flexStatusLabels, fulfillmentTypeLabel, paymentMethodLabel } from '../../lib/salesConstants'
import { formatGs, getDisplayImageUrl, imageFallback } from '../../lib/utils'

export const orderTime = sale => formatDatePy(sale.created_at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function OrderProductPhoto({ product }) {
  const original = product?.main_image_url
  const src = getDisplayImageUrl(original, { width: 144, height: 144, resize: 'contain' })
  function handleError(event) {
    const failed = event.currentTarget.getAttribute('src')
    if (failed === '/placeholder.svg') return
    if (failed === src && original !== src) event.currentTarget.src = original
    else imageFallback(event)
  }
  return <img className="day-photo" src={src} alt="" width="48" height="48"
    loading="lazy" decoding="async" onError={handleError} />
}

export function OrderCustomerType({ sale, detail = false }) {
  return <small className="day-customer-type" data-channel={sale.is_wholesale ? 'wholesale' : sale.sale_type}>
    {orderCustomerLabel(sale, detail)}
  </small>
}

export function OrderBadge({ sale }) {
  const group = orderGroup(sale)
  return <span className={'day-tag day-' + group}>
    {{ done: 'Entregado', cancelled: 'Cancelado' }[group] || groups[group]}
  </span>
}

function messageFor(sale, due) {
  const greeting = '¡Hola, ' + customerName(sale).split(' ')[0] + '! Te escribimos de Camaraza por tu pedido ' + orderCode(sale) + '. '
  if (sale.status === 'delivered_paid') return greeting + '¿Recibiste todo bien?'
  const next = sale.fulfillment_type === 'pickup'
    ? 'Podés presentar este número en Caja para retirar tu pedido.'
    : sale.status === 'out_for_delivery' ? 'Tu pedido ya está en reparto.'
      : '¿Nos confirmás la dirección y el horario para la entrega' + (sale.delivery_city ? ' en ' + sale.delivery_city : '') + '?'
  return greeting + next + (due ? ' El saldo es de ' + formatGs(due) : '')
}

function WhatsAppDraft({ sale, url, onClose, act, disabled }) {
  const [text, setText] = useState(() => messageFor(sale, orderAmounts(sale).due))
  return <section className="day-block">
    <label>Mensaje de WhatsApp
      <textarea autoFocus rows={5} value={text} onChange={event => setText(event.target.value)} />
    </label>
    <div className="day-buttons">
      <button onClick={onClose}>Volver</button>
      {text.trim() && <a className="day-link day-wa" href={url + '?text=' + encodeURIComponent(text.trim())} target="_blank" rel="noreferrer">
        Abrir WhatsApp <ArrowUpRight />
      </a>}
      {sale.status === 'confirmed' && !sale.customer_contacted_at &&
        <button className="day-primary" disabled={disabled} onClick={() => act({ p_contacted: true })}>Marcar contactado</button>}
    </div>
  </section>
}

function ChargeLine({ label, children }) {
  return <div className="day-pair"><span>{label}</span><b>{children}</b></div>
}

function OrderCharges({ sale, account }) {
  const { total, received, due } = orderAmounts(sale)
  const cancelled = sale.status === 'cancelled'
  const transfer = Number(sale.register_transfer_amount || 0)
  const pickup = sale.fulfillment_type === 'pickup'
  const items = sale.items?.length ? sale.items : [{
    id: sale.id, product: sale.product, product_name_snapshot: sale.product_name_snapshot || 'Productos', line_subtotal: sale.product_sale_price
  }]
  return <>
    <section className="day-lines">
      <h3>Productos y cobro</h3>
      {items.map(item => {
        const subtotal = item.line_subtotal ?? (item.unit_sale_price == null ? null : item.unit_sale_price * item.quantity)
        return <div className="day-pair day-product-line" key={item.id}>
          <div className="day-item">
            <OrderProductPhoto product={item.product} />
            <div>{item.quantity && <span>{item.quantity}×</span>}{item.product_name_snapshot}</div>
          </div>
          {subtotal != null && <b>{formatGs(subtotal)}</b>}
        </div>
      })}
      <ChargeLine label="Envío">{Number(sale.delivery_charged) ? formatGs(sale.delivery_charged) : pickup ? 'Retiro sin costo' : 'Sin costo'}</ChargeLine>
      {!cancelled && <>
        <ChargeLine label="Medio de cobro">{account}</ChargeLine>
        {transfer > 0 && <ChargeLine label="Transferencia">{formatGs(transfer)}</ChargeLine>}
        {sale.cash_tendered_amount != null && <>
          <ChargeLine label="Efectivo recibido">{formatGs(sale.cash_tendered_amount)}</ChargeLine>
          <ChargeLine label="Vuelto">{formatGs(Math.max(0, sale.cash_tendered_amount - (total - transfer)))}</ChargeLine>
        </>}
        {received > 0 && due > 0 && <ChargeLine label="Anticipo">− {formatGs(received)}</ChargeLine>}
      </>}
    </section>
    <div className="day-pay">
      <div><b>{cancelled ? 'Importe anulado' : !due ? 'Total cobrado' : received ? 'Saldo a cobrar' : 'Total a cobrar'}</b>
        {received > 0 && due > 0 && <small>Total {formatGs(total)}</small>}</div>
      <strong className={!due && !cancelled ? 'day-paid' : ''}>{formatGs(due || total)}</strong>
    </div>
  </>
}

export function DailyOrderDetail({ sale, back, act, disabled, saving, onSaved }) {
  const managed = useManagedDelivery(sale)
  const [panel, setPanel] = useState('')
  const contact = customerWhatsApp(customerPhone(sale))
  const pickup = sale.fulfillment_type === 'pickup'
  const cancelled = sale.status === 'cancelled'
  const done = sale.flex_commercial ? sale.flex_logistics==='delivered' && ['paid','credit'].includes(sale.flex_financial) : sale.status === 'delivered_paid'
  const route = sale.status === 'out_for_delivery'
  const { due } = orderAmounts(sale)
  const account = sale.account?.name || (sale.payment_method ? paymentMethodLabel(sale.payment_method) : 'Por definir')
  const to = '/admin/ventas/' + sale.id
  const close = () => setPanel('')
  const action = sale.flex_logistics==='delivered' ? 'collect' : due ? 'both' : 'deliver'
  const confirmLabel = action==='collect'?'Cobrar saldo':due?'Cobrar y entregar':'Registrar entrega'
  return <aside className="day-detail" aria-label="Detalle del pedido" onKeyDown={e => {
    if (e.key === 'Escape' && panel !== 'cancel' && !disabled) { if (panel) close(); else back() }
  }}>
    <button className="day-back" onClick={back} disabled={saving}><ArrowLeft /> Volver a pedidos</button>
    <div className="day-pair">
      <h2><Link to={to} state={{ fromOperations: true }}>{orderCode(sale)} <ArrowUpRight /></Link></h2>
      <OrderBadge sale={sale} />
    </div>
    {sale.flex_commercial && <small>{flexStatusLabels(sale).join(' · ')}</small>}
    {!!sale.flex_warnings?.length && <div className="day-notice" role="status">{sale.flex_warnings.join(' · ')}</div>}
    {!disabled && <div className="day-buttons">
      <FlexibleSale saleId={sale.id} label="Editar pedido" onSaved={onSaved}/>
      {!cancelled && !done && sale.flex_logistics!=='returned' &&
        <FlexibleSale saleId={sale.id} label={confirmLabel} mode="collect" className="day-primary"
          defaults={{action}} onSaved={onSaved}/>}
    </div>}
    <div className="day-client">
      <div><strong>{customerName(sale)}</strong><small>{customerPhone(sale) || 'Sin celular'}</small></div>
      {!managed && !cancelled && contact && <button className="day-wa" aria-expanded={panel === 'chat'} onClick={() => setPanel(panel === 'chat' ? '' : 'chat')} disabled={saving}>
        <MessageCircle /> WhatsApp
      </button>}
    </div>
    <OrderCustomerType sale={sale} detail />
    {panel === 'chat' && <WhatsAppDraft sale={sale} url={contact} onClose={close} act={act} disabled={disabled} />}
    <div className="day-dest">
      {pickup ? <Store /> : <Truck />}
      <div><b>{pickup ? 'Retiro en local' : [fulfillmentTypeLabel(sale.fulfillment_type || 'delivery'), sale.delivery_city].filter(Boolean).join(' · ')}</b>
        {sale.delivery_schedule && <small>{sale.delivery_schedule}</small>}
        <small>Pedido de las {orderTime(sale)}{!done && !cancelled && (sale.customer_contacted_at ? ' · Contactado' : ' · Sin contactar')}</small>
      </div>
    </div>
    <OrderCharges sale={sale} account={account} />
    {panel !== 'chat' && <div className="day-actions">
      {!pickup && !done && !cancelled && <Link className="day-link day-primary" to={'/admin/logistica?pedido='+sale.id}><Truck/> Gestionar en Logística</Link>}
      {!managed && !sale.flex_commercial && sale.status === 'confirmed' && <label className="op-contact">
        <input type="checkbox" checked={Boolean(sale.customer_contacted_at)} disabled={disabled}
          onChange={e => act({ p_contacted: e.target.checked })} /> Cliente contactado
      </label>}
      {managed ? null : done ? <>
        <div className="day-completed"><CheckCircle2 /> Entregado y cobrado</div>
        <Link className="day-link day-text-link" to={to} state={{ fromOperations: true }}>Gestionar devolución en Ventas <ArrowUpRight /></Link>
      </> : cancelled ? <CancellationSummary sale={sale}/> : canCollectPickup(sale) ?
        <Link className="day-link day-primary" to={'/admin/caja?pedido=' + sale.sale_number}><Store /> Cobrar en Caja</Link>
        : route || sale.flex_commercial ? null : !pickup && sale.status === 'confirmed' ?
          <button className="day-primary op-next" disabled={disabled} onClick={() => act({ p_next_status: 'out_for_delivery' })}>
            <Truck /> {saving ? 'Guardando…' : 'Enviar a reparto'}
          </button>
          : <Link className="day-link day-primary" to={to} state={{ fromOperations: true }}>Gestionar en el pedido <ArrowUpRight /></Link>}
      {!managed && !sale.flex_commercial && matchesGroup(sale, 'pending') && <button className="day-cancel" aria-haspopup="dialog"
        disabled={disabled} onClick={()=>setPanel('cancel')}><CircleX/> Cancelar pedido</button>}
    </div>}
    {panel === 'cancel' && <CancelOrderDialog sale={sale} act={act} close={close} saving={saving}/>}
  </aside>
}
