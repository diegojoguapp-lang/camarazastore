import { useCallback, useEffect, useState } from 'react'
import {useBoard} from '../../logistics/ui'
import {range} from '../../logistics/model'
import { PrintableReceipt } from '../RegisterReceipt'
import { BillingButton } from '../../components/Billing'
import { supabase } from '../../lib/supabase'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Pencil } from 'lucide-react'
import { AdminPageHeader, AdminStatusBadge, MoneyCell, StickySummary } from '../../components/AdminUX'
import { getFinancialAccounts } from '../../lib/adminFinanceApi'
import { getAdminSaleById, getSaleEvents, updateSaleStatus } from '../../lib/adminSalesApi'
import { formatDateTimePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { fulfillmentTypeLabel, paymentMethodLabel, paymentTimingLabel, saleStatusLabel } from '../../lib/salesConstants'
import { CancellationFields } from '../../components/CancellationFields'
import { canCollectPickup, saleCode, cancellationLabel } from '../../lib/businessOperations'
import { customerWhatsApp } from '../../lib/operationDates'

const OPERATIONAL_STATUSES = ['confirmed', 'out_for_delivery', 'delivered_paid', 'cancelled']

function DetailItem({ label, value }) {
  return <div><span>{label}</span><strong>{value || '-'}</strong></div>
}

function itemTotals(item) {
  return {
    subtotal: Number(item.line_subtotal || Number(item.unit_sale_price || 0) * Number(item.quantity || 0)),
    cost: Number(item.line_cost_total || Number(item.unit_cost_snapshot || 0) * Number(item.quantity || 0)),
    commission: Number(item.line_commission_total || Number(item.unit_commission_snapshot || 0) * Number(item.quantity || 0))
  }
}

export function SaleDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [sale, setSale] = useState(null)
  const board=useBoard(null,null,id)
  const job=board.data?.jobs.find(j=>j.id===id)
  const managed=!!job?.managed&&!['cancelled','returned','delivered_paid'].includes(sale?.status)
  const trip=board.data?.routes.find(r=>r.id===job?.route)
  const [receipt, setReceipt] = useState(null)
  const [showReceipt, setShowReceipt] = useState(false)
  useEffect(() => {
    let active = true
    setReceipt(null)
    if (sale?.sale_number && sale.status === 'delivered_paid') {
      Promise.resolve(supabase.rpc('pos_receipts', {p_number:sale.sale_number})).then(({data}) => {
        if (active && data?.[0]) setReceipt(data[0])
      }).catch(() => {})
    }
    return () => { active = false }
  }, [sale?.sale_number, sale?.status])
  const [events, setEvents] = useState([])
  const [accounts, setAccounts] = useState([])
  const [status, setStatus] = useState('')
  const [notes, setNotes] = useState('')
  const [cancellationReason, setCancellationReason] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [financialAccountId, setFinancialAccountId] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      setLoading(true)
      const [saleData, eventRows, accountRows] = await Promise.all([getAdminSaleById(id), getSaleEvents(id), getFinancialAccounts().catch(() => [])])
      setSale(saleData)
      setStatus(saleData.status)
      setPaymentMethod(saleData.payment_method || 'cash')
      setFinancialAccountId(saleData.financial_account_id || '')
      setEvents(eventRows)
      setAccounts(accountRows.filter((account) => account.is_active))
    } catch (err) {
      setError(err.message || 'No se pudo cargar la venta.')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { load() }, [load])

  const submitStatus = async (event) => {
    event.preventDefault()
    if (!status || status === sale.status) return
    try {
      setSaving(true)
      setError('')
      setMessage('')
      await updateSaleStatus(id, status, {
        notes,
        cancellation_reason: cancellationReason,
        payment_method: paymentMethod,
        financial_account_id: financialAccountId
      })
      setNotes('')
      setMessage('Estado actualizado.')
      load()
    } catch (err) {
      setError(err.message || 'No se pudo actualizar el estado.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="admin-page ax-page"><p>Cargando...</p></div>
  if (!sale) return <div className="admin-page ax-page"><div className="error-box">Venta no encontrada.</div></div>
  const pickupContact = customerWhatsApp(sale.customer_phone_snapshot || sale.customer?.phone)
  const pickupMessage = `Tu pedido ${saleCode(sale)} de Camaraza Store es para retiro en el local. Podés presentar este número en Caja.`

  return (
    <div className="admin-page ax-page">
      <AdminPageHeader
        eyebrow="Venta"
        title={saleCode(sale)}
        description={`${sale.customer_display_name || 'Cliente'} - ${sale.is_wholesale ? 'Mayorista' : sale.sale_type === 'direct' ? 'Cliente final' : sale.reseller?.full_name || 'Revendedor'}`}
        actions={(
          <>
            <button className="secondary-button" onClick={() => location.state?.fromSales || location.state?.fromOperations || location.state?.fromProfits ? navigate(-1) : navigate('/admin/ventas')}>
              <ArrowLeft size={16} /> {location.state?.fromProfits ? 'Ganancias' : location.state?.fromOperations ? 'Operación diaria' : 'Ventas'}
            </button>
            {sale.fulfillment_type !== 'pickup' && !['cancelled','delivered_paid','returned'].includes(sale.status) && <Link className="secondary-button" to={'/admin/logistica?pedido='+sale.id}>Ver en Logística</Link>}
            {canCollectPickup(sale) && <Link className="primary-button" to={'/admin/caja?pedido=' + sale.sale_number}>Cobrar pedido</Link>}
            {sale.sale_number && <BillingButton number={sale.sale_number}/>}
            {!managed && <Link className="secondary-button" to={`/admin/ventas/${sale.id}/editar`}><Pencil size={16} /> Editar</Link>}
          </>
        )}
      />

      {error && <div className="error-box">{error}</div>}
      {message && <div className="toast">{message}</div>}
      {sale.fulfillment_type === 'pickup' && <section className="ax-panel">
        <h2>Retiro en el local</h2>

        <p>{sale.customer_display_name} · {sale.customer_phone_snapshot || sale.customer_display_phone} · <strong>{formatGs(sale.total_collected)}</strong> · {saleStatusLabel(sale.status)}</p>
        <div className="row-actions">
          <button type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(saleCode(sale)); setMessage('Número de pedido copiado.') }
            catch { setMessage('Podés seleccionar y copiar el número que aparece arriba.') }
          }}>Copiar número</button>
          {pickupContact && <a className="secondary-button" href={pickupContact + '?text=' + encodeURIComponent(pickupMessage)} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>}
          {(sale.financial_income_movement_id || receipt) && <Link className="secondary-button" to={'/admin/finanzas?pedido='+sale.id}>Ver cobro en Finanzas</Link>}
        </div>
      </section>}

      {receipt && <details className="ax-panel" onToggle={event => setShowReceipt(event.currentTarget.open)}><summary>Comprobante n.º {receipt.number}</summary>{showReceipt && <PrintableReceipt ticket={receipt}/>}<button type="button" onClick={() => window.print()}>Imprimir este ticket</button></details>}
      <div className="ax-detail-layout">
        <div className="ax-form-main">
          <section className="ax-panel">
            <h2>Cliente</h2>
            <div className="ax-info-grid">
              <DetailItem label="Nombre" value={sale.customer?.full_name || sale.customer_name_snapshot} />
              <DetailItem label="Telefono" value={sale.customer?.phone || sale.customer_phone_snapshot} />
              <DetailItem label="Ciudad" value={sale.customer?.city || sale.delivery_city} />
              <DetailItem label="Direccion" value={sale.customer?.address} />
              <DetailItem label="Referencia" value={sale.customer?.reference} />
              <DetailItem label="Pago adelantado" value={sale.customer?.requires_advance_payment ? 'Si' : 'No'} />
            </div>
          </section>

          <section className="ax-panel">
            <h2>{sale.sale_type === 'direct' ? 'Tipo y productos' : 'Revendedor y productos'}</h2>
            <div className="ax-info-grid">
              <DetailItem label="Origen" value={{web:'Web',counter:'Mostrador'}[sale.register_origin] || 'Sin registrar'} />
              <DetailItem label="Tarifa" value={sale.is_wholesale ? 'Mayorista' : sale.sale_type === 'direct' ? 'Cliente final' : 'Revendedor'} />
              {sale.sale_type !== 'direct' && <DetailItem label="Revendedor" value={`${sale.reseller?.reseller_code || ''} ${sale.reseller?.full_name || ''}`} />}
              <DetailItem label="Resumen" value={sale.product_name_snapshot} />
              <DetailItem label="Cantidad total" value={sale.quantity} />
            </div>
          </section>

          <section className="ax-panel">
            <h2>Productos</h2>
            <div className="ax-sale-items-detail">
              {(sale.items || []).map((item) => {
                const line = itemTotals(item)
                return (
                  <div key={item.id || `${item.product_id}-${item.sort_order}`}>
                    <div>
                      <strong>{item.product_name_snapshot}</strong>
                      <span>{item.product_model_snapshot || '-'}</span>
                    </div>
                    <span>{item.quantity} x {formatGs(item.unit_sale_price)}</span>
                    <span>Subtotal {formatGs(line.subtotal)}</span>
                    <span>Costo {formatGs(line.cost)}</span>
                    {sale.sale_type !== 'direct' && <span>Comision {formatGs(line.commission)}</span>}
                    <strong>Ganancia {formatGs(line.subtotal - line.cost - line.commission)}</strong>
                  </div>
                )
              })}
              {!sale.items?.length && <p>No hay items cargados.</p>}
            </div>
          </section>

          <section className="ax-panel">
            <h2>Entrega y pago</h2>
            <div className="ax-info-grid">
              <DetailItem label="Ciudad" value={sale.delivery_city || sale.customer?.city} />
              <DetailItem label="Tipo de envio" value={fulfillmentTypeLabel(sale.fulfillment_type)} />
              <DetailItem label="Horario" value={job?.departure?range(job):sale.delivery_schedule} />
              {job&&<><DetailItem label="Destinatario" value={job.recipient||job.name}/>
              <DetailItem label="Repartidor" value={job.driverName?job.driverName+' · Ruta '+(trip?.code||''):'Sin asignar'}/>
              <DetailItem label="Coordinación" value={job.confirmed?'Con '+(job.recipient||job.name)+' · '+job.operator+' · '+formatDateTimePy(job.confirmed)+' · '+job.via:job.sent?'Esperando confirmación':'Por coordinar'}/>
              {job.reference?.split('\n').map((line,i)=><DetailItem key={i} label={'Referencia '+(i+1)} value={line}/>)}</>}
              <DetailItem label="Forma de pago" value={sale.payment_method === 'cash' && sale.register_transfer_amount > 0 ? 'Efectivo + transferencia' : paymentMethodLabel(sale.payment_method)} />
              {sale.payment_method === 'cash' && sale.register_transfer_amount > 0 && <>
                <DetailItem label="Efectivo aplicado" value={formatGs(sale.total_collected - sale.register_transfer_amount)} />
                <DetailItem label="Transferencia acreditada" value={formatGs(sale.register_transfer_amount)} />
              </>}
              <DetailItem label="Cuenta de cobro" value={sale.account?.name || accounts.find((account) => account.id === sale.financial_account_id)?.name} />
              <DetailItem label={sale.status === 'delivered_paid' ? 'Monto cobrado' : 'Total del pedido'} value={formatGs(sale.total_collected)} />
              <DetailItem label="Momento del pago" value={paymentTimingLabel(sale.payment_timing)} />
              <DetailItem label="Entregado" value={formatDateTimePy(sale.delivered_at)} />
              <DetailItem label="Coordinado" value={formatDateTimePy(sale.confirmed_at)} />
              <DetailItem label="En camino" value={formatDateTimePy(sale.dispatched_at)} />
              {sale.cancelled_at && <DetailItem label="Cancelado" value={formatDateTimePy(sale.cancelled_at)} />}
              {sale.returned_at && <DetailItem label="Devuelto" value={formatDateTimePy(sale.returned_at)} />}
              {sale.status === 'cancelled' && <DetailItem label="Motivo" value={cancellationLabel(sale.cancellation_reason)} />}
              {sale.cancellation_note && <DetailItem label="Nota de cancelacion" value={sale.cancellation_note} />}
            </div>
          </section>

          <section className="ax-panel">
            <h2>Linea de tiempo</h2>
            <div className="ax-timeline-list">
              {events.map((item) => (
                <div key={item.id}>
                  <strong>{item.event_type}</strong>
                  <span>{formatDateTimePy(item.created_at)}</span>
                  <p>{item.from_status ? `${saleStatusLabel(item.from_status)} -> ${saleStatusLabel(item.to_status)}` : saleStatusLabel(item.to_status)}</p>
                  {item.notes && <p>{item.notes}</p>}
                </div>
              ))}
              {!events.length && <p>No hay eventos todavia.</p>}
            </div>
          </section>
        </div>

        <StickySummary
          title="Resumen interno"
          items={[
            { label: 'Estado', value: <AdminStatusBadge tone={sale.status === 'delivered_paid' ? 'success' : 'neutral'}>{saleStatusLabel(sale.status)}</AdminStatusBadge> },
            { label: 'Precio producto', value: <MoneyCell value={sale.product_sale_price} /> },
            { label: 'Costo producto', value: <MoneyCell value={sale.product_cost} /> },
            { label: 'Envio cobrado', value: <MoneyCell value={sale.delivery_charged} /> },
            ...(sale.sale_type === 'direct' ? [] : [{ label: 'Comision', value: <MoneyCell value={sale.reseller_commission} /> }]),
            { label: sale.status === 'delivered_paid' ? 'Total cobrado' : 'Total del pedido', value: <MoneyCell value={sale.total_collected} /> },
            { label: 'Ganancia Camaraza', value: <span className={Number(sale.camaraza_net_profit || 0) < 0 ? 'ax-negative' : ''}>{formatGs(sale.camaraza_net_profit)}</span> }
          ]}
        >
          {managed ? <Link className="primary-button" to={'/admin/logistica?pedido='+sale.id}>Gestionar envío en Logística</Link> : <form className="ax-drawer-form" onSubmit={submitStatus}>
            <label>Cambiar estado<select value={status} onChange={(e) => setStatus(e.target.value)}>
              {OPERATIONAL_STATUSES.map((item) => <option key={item} value={item}>{saleStatusLabel(item)}</option>)}
              {sale.status === 'delivered_paid' && <option value="returned">Registrar devolucion</option>}
            </select></label>
            {status === 'delivered_paid' && sale.status !== 'delivered_paid' && (
              <>
                <label>Metodo de pago
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    <option value="cash">Efectivo</option>
                    <option value="transfer">Transferencia</option>
                    <option value="qr">QR</option>
                    <option value="card">Tarjeta</option>
                    <option value="other">Otro</option>
                  </select>
                </label>
                <label>Cuenta donde ingreso
                  <select value={financialAccountId} onChange={(e) => setFinancialAccountId(e.target.value)}>
                    <option value="">Seleccionar cuenta</option>
                    {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                  </select>
                </label>
              </>
            )}
            {status === 'cancelled' && sale.status !== 'cancelled' && <CancellationFields reason={cancellationReason} onChange={setCancellationReason} />}
            <label>Nota opcional<textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
            <button className="primary-button" type="submit" disabled={saving || status === sale.status}>{saving ? 'Guardando...' : 'Actualizar estado'}</button>
          </form>}
        </StickySummary>
      </div>
    </div>
  )
}
