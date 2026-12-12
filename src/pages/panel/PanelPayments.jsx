import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, WalletCards } from 'lucide-react'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { CompactPageHeader, SettingsRow } from '../../components/ResellerUX'
import { getMyCommissionPayments } from '../../lib/resellerCommissionsApi'
import { getMySalesSummary } from '../../lib/resellerSalesApi'
import { paymentStatusLabel } from '../../lib/commissionConstants'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { CommissionBalances } from '../../components/CommissionBalances'

export function PanelPayments() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    setError(false)
    Promise.all([getMyCommissionPayments(), getMySalesSummary()])
      .then(([payments,summary]) => { if (active) setData({payments,summary}) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [retry])

  return <ResellerPanelLayout><div className="rx-page">
    <CompactPageHeader title="Mis pagos" subtitle={data?.summary.nextPaymentDate && 'Próxima fecha de pago · '+formatDatePy(data.summary.nextPaymentDate)} />
    {error ? <div role="alert" className="error-box">No se pudieron cargar tus pagos. <button onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div>
      : !data ? <p role="status">Cargando pagos…</p> : <>
        <CommissionBalances balances={data.summary.balances}/>
        <section>
          <div className="rx-section-head"><h2>Historial de pagos</h2></div>
          <div className="rx-order-list">
            {data.payments.map(payment =>
              <Link to={'/panel/pagos/'+payment.id} key={payment.id} className="rx-payment">
                <span><strong>{formatDatePy(payment.batch?.period_start)} al {formatDatePy(payment.batch?.period_end)}</strong>
                  <small>{[payment.bank_name_snapshot, payment.payment_date && formatDatePy(payment.payment_date),payment.voucher_url && 'Con comprobante'].filter(Boolean).join(' · ') || 'Ver detalle'}</small></span>
                <span className="rx-order-value"><strong>{formatGs(payment.net_paid)}</strong><small>{paymentStatusLabel(payment.status)}</small></span>
                <ChevronRight size={18} aria-hidden="true"/>
              </Link>)}
            {!data.payments.length && <p className="rx-empty">Acá vas a ver tus pagos y sus comprobantes.</p>}
          </div>
        </section>
        <div className="rx-settings-group">
          <SettingsRow icon={WalletCards} label="Cuenta bancaria" detail="Dónde recibís tus comisiones" to="/panel/cuenta-bancaria" />
        </div>
      </>}
  </div></ResellerPanelLayout>
}
