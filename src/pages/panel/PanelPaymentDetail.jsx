import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { CompactPageHeader } from '../../components/ResellerUX'
import { getMyCommissionPayment } from '../../lib/resellerCommissionsApi'
import { paymentStatusLabel } from '../../lib/commissionConstants'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { orderCode } from '../../lib/operationDates'

export function PanelPaymentDetail() {
  const { id } = useParams()
  const [payment, setPayment] = useState(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    setPayment(null)
    setError(false)
    getMyCommissionPayment(id)
      .then(data => { if (active) setPayment(data) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [id])

  return <ResellerPanelLayout><div className="rx-page">
    <Link className="back-link" to="/panel/pagos"><ArrowLeft size={16}/> Mis pagos</Link>
    {error ? <div role="alert" className="error-box">No se pudo abrir este pago.</div> :
      !payment ? <p role="status">Cargando pago…</p> : <>
        <CompactPageHeader title={formatGs(payment.net_paid)} subtitle={[paymentStatusLabel(payment.status),payment.payment_date && formatDatePy(payment.payment_date)].filter(Boolean).join(' · ')}/>
        <div className="rx-pair">
          <section className="rx-section">
            <h2>Detalle del pago</h2>
            <div className="rx-info-list">
              <div><span>Período</span><strong>{formatDatePy(payment.batch?.period_start)} al {formatDatePy(payment.batch?.period_end)}</strong></div>
              <div><span>Comisión bruta</span><strong>{formatGs(payment.gross_commission)}</strong></div>
              <div><span>Ajustes positivos</span><strong>{formatGs(payment.adjustments)}</strong></div>
              <div><span>Descuentos</span><strong>{formatGs(payment.discounts)}</strong></div>
            </div>
          </section>
          <section className="rx-section">
            <h2>Cuenta de destino</h2>
            <div className="rx-info-list">
              <div><span>Banco</span><strong>{payment.bank_name_snapshot || '—'}</strong></div>
              <div><span>Alias</span><strong>{payment.bank_alias_snapshot || '—'}</strong></div>
              <div><span>Titular</span><strong>{payment.bank_holder_snapshot || '—'}</strong></div>
              {payment.voucher_number && <div><span>Comprobante</span><strong>{payment.voucher_number}</strong></div>}
            </div>
            {/^https?:\/\//i.test(payment.voucher_url) && <a className="rx-text" href={payment.voucher_url} target="_blank" rel="noreferrer">Abrir comprobante <ExternalLink size={16}/></a>}
          </section>
        </div>
        {!!payment.items?.length && <section>
          <div className="rx-section-head"><h2>Ventas incluidas</h2></div>
          <div className="rx-order-list">
            {payment.items.map(({id:itemId,sale,commission_amount_snapshot:amount}) =>
              <Link className="rx-payment" key={itemId} to={'/panel/ventas/'+sale.id} state={{from:'/panel/pagos/'+id}}>
                <span><small>{orderCode(sale)} · {formatDatePy(sale.delivered_at)}</small>{sale.product_name_snapshot}</span>
                <strong>{formatGs(amount)}</strong><ChevronRight size={18}/>
              </Link>)}
          </div>
        </section>}
        {!!payment.applied_adjustments?.length && <section className="rx-section">
          <h2>Ajustes aplicados</h2>
          {payment.applied_adjustments.map(item => <div className="rx-finance-row" key={item.id}>
            <span>{item.adjustment?.reason || 'Ajuste de comisión'}</span><strong>{formatGs(item.amount_applied)}</strong>
          </div>)}
        </section>}
      </>}
  </div></ResellerPanelLayout>
}
