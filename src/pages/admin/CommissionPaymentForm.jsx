import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Save } from 'lucide-react'
import { AdminDataTable, AdminPageHeader, DateCell, MoneyCell, StickySummary } from '../../components/AdminUX'
import { getFinancialAccounts } from '../../lib/adminFinanceApi'
import { createCommissionPayment, getBankAccountForReseller, getCommissionBatch, getCommissionBatchOverview, getCommissionBatchSales } from '../../lib/adminCommissionsApi'
import { calculateNetPaid } from '../../lib/commissionConstants'
import { formatDatePy } from '../../lib/dateUtils'
import { businessDate } from '../../lib/operationDates'

const emptyForm = {
  prepare_only: true,
  adjustments: 0,
  discounts: 0,
  payment_method: 'transferencia',
  payment_date: '',
  voucher_url: '',
  voucher_number: '',
  financial_account_id: '',
  notes: ''
}

export function CommissionPaymentForm() {
  const { batchId, resellerId } = useParams()
  const navigate = useNavigate()
  const [batch, setBatch] = useState(null)
  const [sales, setSales] = useState([])
  const [overview, setOverview] = useState(null)
  const [bankAccount, setBankAccount] = useState(null)
  const [accounts, setAccounts] = useState([])
  const [form, setForm] = useState(() => ({ ...emptyForm, payment_date: businessDate() }))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const gross = useMemo(() => sales.reduce((sum, sale) => sum + Number(sale.reseller_commission || 0), 0), [sales])
  const net = calculateNetPaid({ gross_commission: gross, adjustments: form.adjustments, discounts: Number(form.discounts || 0) + Math.abs(Number(overview?.pending_adjustments || 0)) })
  const reseller = overview ? { full_name: overview.reseller_name, reseller_code: overview.reseller_code } : sales[0]?.reseller

  useEffect(() => {
    async function load() {
      try {
        setLoading(true)
        const batchData = await getCommissionBatch(batchId)
        const [saleRows, overviewRows, bank, accountRows] = await Promise.all([
          getCommissionBatchSales(batchId, resellerId),
          getCommissionBatchOverview(batchId),
          getBankAccountForReseller(resellerId),
          getFinancialAccounts()
        ])
        setBatch(batchData)
        setSales(saleRows)
        setOverview(overviewRows.find((row) => row.reseller_id === resellerId) || null)
        setBankAccount(bank)
        setAccounts(accountRows.filter((account) => account.is_active))
      } catch (err) {
        setError(err.message || 'No se pudo preparar el pago.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [batchId, resellerId])

  const setField = (field, value) => setForm((prev) => ({ ...prev, [field]: value }))

  const submit = async (event) => {
    event.preventDefault()
    if (!sales.length) {
      setError('No hay ventas pendientes para este revendedor.')
      return
    }
    if (!bankAccount) {
      setError('El revendedor no tiene cuenta bancaria cargada.')
      return
    }

    try {
      setSaving(true)
      setError('')
      const payment = await createCommissionPayment({
        batchId,
        resellerId,
        sales,
        bankAccount,
        form
      })
      navigate(`/admin/comisiones/pagos/${payment.id}`)
    } catch (err) {
      if (err.paymentId) { navigate(`/admin/comisiones/pagos/${err.paymentId}`); return }
      setError(err.message || 'No se pudo crear el pago.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="admin-page ax-page"><p>Cargando...</p></div>

  const columns = [
    { key: 'delivered_at', label: 'Entregada', render: (sale) => <DateCell value={sale.delivered_at} /> },
    { key: 'product', label: 'Producto', render: (sale) => sale.product_name_snapshot },
    { key: 'commission', label: 'Comision', align: 'right', render: (sale) => <MoneyCell value={sale.reseller_commission} /> }
  ]

  return (
    <div className="admin-page ax-page">
      <AdminPageHeader
        eyebrow="Crear pago"
        title={reseller?.full_name || 'Revendedor'}
        description={batch ? `${formatDatePy(batch.period_start)} al ${formatDatePy(batch.period_end)} · Pago programado ${formatDatePy(batch.payment_day)}` : 'Preparacion de pago'}
        actions={<Link className="secondary-button" to={`/admin/comisiones/${batchId}`}><ArrowLeft size={16} /> Volver</Link>}
      />
      {error && <div className="error-box">{error}</div>}

      <form className="ax-sale-form" onSubmit={submit}>
        <div className="ax-form-main">
          <section className="form-section">
            <h2>Cuenta bancaria</h2>
            {bankAccount ? (
              <div className="ax-info-grid">
                <div><span>Banco</span><strong>{bankAccount.bank_name}</strong></div>
                <div><span>Alias</span><strong>{bankAccount.bank_alias || '-'}</strong></div>
                <div><span>Titular</span><strong>{bankAccount.bank_holder}</strong></div>
                <div><span>Documento</span><strong>{bankAccount.bank_document || '-'}</strong></div>
              </div>
            ) : <div className="error-box">Este revendedor no tiene cuenta bancaria cargada.</div>}
          </section>

          <section className="form-section">
            <h2>Ventas incluidas</h2>
            <AdminDataTable
              columns={columns}
              rows={sales}
              loading={false}
              empty="No hay ventas pendientes para este revendedor."
            />
          </section>

          <section className="form-section">
            <h2>Datos del pago</h2>
            <label className="checkbox-label"><input type="checkbox" checked={form.prepare_only} onChange={(e) => setField('prepare_only', e.target.checked)} /> Preparar liquidacion sin confirmar pago</label>
            <div className="form-grid">
              <label>Ajuste positivo<input type="number" min="0" value={form.adjustments} onChange={(e) => setField('adjustments', e.target.value)} /></label>
              <label>Descuento<input type="number" min="0" value={form.discounts} onChange={(e) => setField('discounts', e.target.value)} /></label>
              <label>Fecha<input type="date" disabled={form.prepare_only} required={!form.prepare_only} min={batch?.payment_day} max={businessDate()} value={form.payment_date} onChange={(e) => setField('payment_date', e.target.value)} /></label>
              <label>Metodo<input value={form.payment_method} onChange={(e) => setField('payment_method', e.target.value)} /></label>
              <label>Cuenta Camaraza *
                <select value={form.financial_account_id} onChange={(e) => setField('financial_account_id', e.target.value)} required={!form.prepare_only} disabled={form.prepare_only}>
                  <option value="">Seleccionar cuenta</option>
                  {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </select>
              </label>
              <label>Comprobante URL<input value={form.voucher_url} onChange={(e) => setField('voucher_url', e.target.value)} /></label>
              <label>Nro. transferencia<input value={form.voucher_number} onChange={(e) => setField('voucher_number', e.target.value)} /></label>
            </div>
            <label>Observacion<textarea value={form.notes} onChange={(e) => setField('notes', e.target.value)} /></label>
          </section>
        </div>

        <StickySummary
          title="Resumen de pago"
          items={[
            { label: 'Ventas', value: sales.length },
            { label: 'Total comision', value: <MoneyCell value={gross} /> },
            { label: 'Ajustes pendientes', value: <MoneyCell value={overview?.pending_adjustments || 0} /> },
            { label: 'Ajustes', value: <MoneyCell value={form.adjustments} /> },
            { label: 'Descuentos', value: <MoneyCell value={form.discounts} /> },
            { label: 'Neto a pagar', value: <MoneyCell value={net} /> }
          ]}
        >
          <button className="primary-button big" type="submit" disabled={saving || !sales.length || !bankAccount || (!form.prepare_only && !form.financial_account_id)}>
            <Save size={18} /> {saving ? 'Guardando...' : form.prepare_only ? 'Preparar liquidacion' : 'Confirmar pago'}
          </button>
        </StickySummary>
      </form>
    </div>
  )
}
