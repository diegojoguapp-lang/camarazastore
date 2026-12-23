import { useEffect, useState } from 'react'
import { useBoard } from '../../logistics/ui'
import { SellerDispatch } from '../../logistics/SellerDispatch'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { OrderTimeline, StatusBadge } from '../../components/ResellerUX'
import { commissionState } from '../../lib/resellerSalesApi'
import { operationRpc } from '../../lib/operationApi'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { orderCode } from '../../lib/operationDates'
import { seller, useResource } from '../../lib/storefront'

const reference = id => seller('reference',{id})

export function PanelSaleDetail() {
  const { id } = useParams()
  const board=useBoard(null,null,id)
  const tracking=board.data?.jobs[0]
  const personal=board.data?.ownPickups?.find(p=>p.id===id)
  const request = useResource(reference,id)
  const from = useLocation().state?.from
  const back = /^\/panel(?:\/ventas|\/pagos(?:\/[\w-]+)?)?(?:\?|$)/.test(from) ? from : '/panel/ventas'
  const [sale, setSale] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setSale(null)
    operationRpc('get_my_operation_sales_v2', { p_id: id })
      .then((result) => { if (active) setSale(result.rows[0] || null) })
      .catch(() => { if (active) setError('No se pudo cargar el pedido.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id])

  if (loading) return <ResellerPanelLayout><div className="rx-page"><div className="rx-empty">Cargando pedido...</div></div></ResellerPanelLayout>

  return (
    <ResellerPanelLayout>
      <div className="rx-page">
        <Link className="back-link" to={back}><ArrowLeft size={16} /> Volver</Link>
        {!sale ? (
          <div className="rx-empty">{error || 'Pedido no encontrado.'}</div>
        ) : (
          <>
            <SellerDispatch id={id} b={board}/>
            <section className="rx-detail-hero">
              <div>
                <span>{formatDatePy(sale.operation_date || sale.created_at)}</span>
                <h1>{orderCode(sale)}</h1>
                {request.data?.ref && <p>Pedido de tienda {request.data.ref}</p>}
                {!sale.items?.length && <p>{sale.product_name_snapshot}</p>}
                <p>{sale.customer_name} {sale.customer_phone_masked ? `- ${sale.customer_phone_masked}` : ''}</p>
              </div>
              {!tracking && <StatusBadge status={sale.status} />}
            </section>

            <section className="rx-section">
              <div className="rx-finance-row"><span>Monto total</span><strong>{formatGs(tracking?.total ?? sale.total_collected ?? sale.product_sale_price)}</strong></div>
              {personal?<><div className="rx-finance-row"><span>Ganancia por cuenta propia</span><strong>{personal.margin==null?'A tu cargo':formatGs(personal.margin)}</strong></div><p>Cobrás la diferencia a tu cliente. Camaraza no la liquida el lunes.</p></>:<><div className="rx-finance-row"><span>Tu comisión</span><strong>{formatGs(sale.reseller_commission)}</strong></div>
              <div className="rx-finance-row"><span>Estado de la comisión</span><strong>{commissionState(sale)}</strong></div></>}
              {sale.delivered_at || sale.created_at ? <div className="rx-finance-row"><span>{sale.delivered_at ? 'Entregado el' : 'Creado el'}</span><strong>{formatDatePy(sale.delivered_at || sale.created_at)}</strong></div> : null}
            </section>

            {!!sale.items?.length && (
              <section className="rx-section">
                <div className="rx-section-head"><h2>Productos</h2></div>
                <div className="rx-sale-items-list">
                  {sale.items.map((item, index) => (
                    <div key={`${item.product_name}-${index}`} className="rx-finance-row">
                      <span>{item.quantity} × {item.product_name}{item.product_model ? ` ${item.product_model}` : ''}</span>
                      <strong>{formatGs(item.line_subtotal)}{!personal && item.line_commission_total != null && <small>Comisión · {formatGs(item.line_commission_total)}</small>}</strong>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {!tracking && <section className="rx-section">
              <div className="rx-section-head"><h2>Seguimiento</h2></div>
              <OrderTimeline sale={sale} />
            </section>}
          </>
        )}
      </div>
    </ResellerPanelLayout>
  )
}
