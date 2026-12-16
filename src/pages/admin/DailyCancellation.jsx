import { useEffect, useRef, useState } from 'react'
import { CircleX, TriangleAlert } from 'lucide-react'
import { CancellationFields } from '../../components/CancellationFields'
import { cancellationLabel } from '../../lib/businessOperations'
import { customerName, dailyCancellation, missedPickup, orderAmounts } from '../../lib/dailyOrders'
import { formatDateTimePy } from '../../lib/dateUtils'
import { orderCode } from '../../lib/operationDates'
import { fulfillmentTypeLabel } from '../../lib/salesConstants'
import { formatGs } from '../../lib/utils'

function PaymentWarning({sale}) {
  const amount = sale.financial_income_movement_id ? Number(sale.total_collected) : Number(sale.amount_received || 0)
  if (!(amount > 0) && sale.payment_timing !== 'prepaid') return null
  return <p className="day-payment-warning"><TriangleAlert/>
    <span>{amount > 0 ? 'Cobro registrado de ' + formatGs(amount) + '.' : 'Pedido marcado con pago anticipado.'}
      {' '}La cancelación no devuelve dinero automáticamente. Revisá el reintegro en Finanzas.</span>
  </p>
}

export function CancellationSummary({sale}) {
  const custom = sale.cancellation_reason === 'other' && sale.cancellation_note
  return <section className="day-void">
    <h3><CircleX/> Pedido cancelado</h3>
    {sale.cancelled_at && <small>{formatDateTimePy(sale.cancelled_at)}</small>}
    <p className="day-reason"><b>Motivo</b> · {custom || cancellationLabel(sale.cancellation_reason)}</p>
    {!custom && sale.cancellation_note && <p className="day-reason">{sale.cancellation_note}</p>}
    <PaymentWarning sale={sale}/>
  </section>
}

export function CancelOrderDialog({sale, act, close, saving}) {
  const dialog = useRef(null)
  const [reason,setReason] = useState('')
  const [note,setNote] = useState('')
  const [error,setError] = useState('')
  const pickup = sale.fulfillment_type === 'pickup'
  const cancellation = dailyCancellation(sale,reason,note)
  useEffect(()=>{
    const node = dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  function confirm(event) {
    event.preventDefault()
    if (!cancellation || saving) return
    setError('')
    act({ p_next_status:'cancelled', ...cancellation }, setError)
  }
  return <dialog className="day-cancel-dialog" ref={dialog} aria-labelledby="day-cancel-heading"
    onCancel={event=>{event.preventDefault(); if (!saving) close()}}>
    <form onSubmit={confirm}>
      <h2 id="day-cancel-heading">Cancelar pedido {orderCode(sale)}</h2>
      <div className="day-cancel-order">
        <strong>{customerName(sale)}</strong>
        <div className="day-pair"><span>{pickup?'Retiro en local':fulfillmentTypeLabel(sale.fulfillment_type || 'delivery')}</span><b>{formatGs(orderAmounts(sale).total)}</b></div>
      </div>
      <p>El pedido pasará a Cancelados y se liberará el stock reservado.</p>
      <PaymentWarning sale={sale}/>
      <fieldset disabled={saving}>
        <CancellationFields reason={reason} onChange={setReason}>
          {pickup && <option value="missed_pickup">{missedPickup}</option>}
        </CancellationFields>
        <label>{reason === 'other' ? 'Explicá el motivo' : 'Nota opcional'}
          <textarea rows={3} value={note} onChange={event=>setNote(event.target.value)}
            required={reason==='other'} placeholder="Escribí qué pasó con el pedido"/>
        </label>
      </fieldset>
      {error && <p className="day-cancel-error" role="alert">{error}</p>}
      <div className="day-buttons">
        <button type="button" onClick={close} disabled={saving}>Volver</button>
        <button type="submit" className="day-primary" disabled={!cancellation || saving}>
          {saving ? 'Cancelando…' : 'Confirmar cancelación'}
        </button>
      </div>
    </form>
  </dialog>
}
