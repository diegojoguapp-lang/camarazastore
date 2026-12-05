import { matchesWords } from '../../lib/recordSearch'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Eye, Pencil, Plus, Search } from 'lucide-react'
import { AdminDataTable, AdminPageHeader, FilterToolbar, MoneyCell, RowActions } from '../../components/AdminUX'
import { getAdminSales, updateSaleStatus } from '../../lib/adminSalesApi'
import { getProducts } from '../../lib/api'
import { getFinancialAccounts } from '../../lib/adminFinanceApi'
import { getResellers } from '../../lib/resellerApi'
import { formatDatePy } from '../../lib/dateUtils'
import { formatGs } from '../../lib/utils'
import { saleStatusLabel } from '../../lib/salesConstants'
import { CancellationFields } from '../../components/CancellationFields'
import { saleCode } from '../../lib/businessOperations'

const emptyFilters = {
  date_from: '',
  date_to: '',
  status: '',
  reseller_id: '',
  product_id: '',
  city: '',
  search: ''
}

const quickFilters = [
  ['today', 'Hoy'],
  ['yesterday', 'Ayer'],
  ['week', 'Esta semana'],
  ['month', 'Este mes'],
  ['confirmed', 'Coordinado'],
  ['out_for_delivery', 'En reparto'],
  ['delivered_paid', 'Entregado y cobrado'],
  ['cancelled', 'Cancelado']
]
const OPERATIONAL_STATUSES = ['confirmed', 'out_for_delivery', 'delivered_paid', 'cancelled']

function dateISO(offset = 0) {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return date.toISOString().slice(0, 10)
}

function weekStartISO() {
  const date = new Date()
  const day = date.getDay() || 7
  date.setDate(date.getDate() - day + 1)
  return date.toISOString().slice(0, 10)
}

function monthStartISO() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`
}

function saleTypeLabel(sale) {
  if(sale.register_origin==='web') return 'Web'
  return sale.is_wholesale ? 'Mayorista' : sale.sale_type === 'direct' ? 'Cliente final' : 'Revendedor'
}

function unitsLabel(sale) {
  const units = (sale.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0) || Number(sale.quantity || 0)
  return units === 1 ? '1 unidad' : `${units} unidades`
}

function productsLabel(sale) {
  const items = sale.items || []
  if (!items.length) return sale.product_name_snapshot || 'Venta'
  if (items.length === 1) return items[0].product_name_snapshot
  return `${items[0].product_name_snapshot} + ${items.length - 1} mas`
}

export function SalesAdmin() {
  const [sales, setSales] = useState([])
  const [resellers, setResellers] = useState([])
  const [products, setProducts] = useState([])
  const [channel,setChannel] = useState('')
  const [accounts, setAccounts] = useState([])
  const [filters, setFilters] = useState(emptyFilters)
  const visibleSales = useMemo(() => sales.filter(s =>
    (!channel || saleTypeLabel(s) === channel) && matchesWords([
      saleCode(s),s.web_request_id,s.customer_display_name,s.customer_display_phone,s.customer_display_city,
      s.reseller?.full_name,s.reseller?.reseller_code,s.product_name_snapshot,...(s.items || []).map(i=>i.product_name_snapshot),
      saleTypeLabel(s),saleStatusLabel(s.status)
    ].join(' '), filters.search)),[sales,channel,filters.search])
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [statusModalSale, setStatusModalSale] = useState(null)
  const [nextStatus, setNextStatus] = useState('')
  const [statusNote, setStatusNote] = useState('')
  const [cancellationReason, setCancellationReason] = useState('')
  const [statusPaymentMethod, setStatusPaymentMethod] = useState('cash')
  const [statusAccountId, setStatusAccountId] = useState('')
  const [statusSaving, setStatusSaving] = useState(false)

  const totals = useMemo(() => ({
    commissions: visibleSales.reduce((sum, sale) => sum + Number(sale.reseller_commission || 0), 0),
    net: visibleSales.reduce((sum, sale) => sum + Number(sale.camaraza_net_profit || 0), 0)
  }), [visibleSales])

  const load = async (nextFilters = filters) => {
    try {
      setLoading(true)
      setError('')
      const [saleRows, resellerRows, productRows, accountRows] = await Promise.all([
        getAdminSales({...nextFilters,search:''}),
        getResellers(),
        getProducts({ includeHidden: true }),
        getFinancialAccounts().catch(() => [])
      ])
      setSales(saleRows)
      setResellers(resellerRows)
      setProducts(productRows)
      setAccounts(accountRows.filter((account) => account.is_active))
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las ventas.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load(emptyFilters) }, [])

  const setFilter = (field, value) => setFilters((prev) => ({ ...prev, [field]: value }))

  const applyQuick = (key) => {
    let next = { ...filters, date_from: '', date_to: '', status: '' }
    if (key === 'today') next = { ...next, date_from: dateISO(), date_to: dateISO() }
    else if (key === 'yesterday') next = { ...next, date_from: dateISO(-1), date_to: dateISO(-1) }
    else if (key === 'week') next = { ...next, date_from: weekStartISO() }
    else if (key === 'month') next = { ...next, date_from: monthStartISO() }
    else next = { ...next, status: key }
    setFilters(next)
    load(next)
  }

  const submitFilters = (event) => {
    event.preventDefault()
    load(filters)
  }

  const openStatusModal = (sale) => {
    setCancellationReason('')
    setStatusModalSale(sale)
    setNextStatus(sale.status)
    setStatusNote('')
    setStatusPaymentMethod(sale.payment_method || 'cash')
    setStatusAccountId(sale.financial_account_id || '')
    setError('')
    setMessage('')
  }

  const closeStatusModal = () => {
    if (statusSaving) return
    setStatusModalSale(null)
    setNextStatus('')
    setStatusNote('')
  }

  const changeStatus = async (event) => {
    event.preventDefault()
    if (!statusModalSale || !nextStatus || nextStatus === statusModalSale.status) {
      closeStatusModal()
      return
    }
    try {
      setStatusSaving(true)
      setMessage('')
      setError('')
      await updateSaleStatus(statusModalSale.id, nextStatus, {
        notes: statusNote,
        cancellation_reason: cancellationReason,
        payment_method: statusPaymentMethod,
        financial_account_id: statusAccountId
      })
      setMessage('Estado actualizado.')
      setStatusModalSale(null)
      setNextStatus('')
      setStatusNote('')
      await load(filters)
    } catch (err) {
      setError(err.message || 'No se pudo cambiar el estado.')
    } finally {
      setStatusSaving(false)
    }
  }

  const columns = [
    { key: 'number', label: 'Pedido', render: (sale) => <Link to={`/admin/ventas/${sale.id}`}>{saleCode(sale)}</Link> },
    { key: 'date', label: 'Fecha', render: (sale) => formatDatePy(sale.created_at) },
    { key: 'customer', label: 'Cliente', render: (sale) => sale.customer_display_name || '-' },
    { key: 'type', label: 'Canal', render: (sale) => saleTypeLabel(sale) },
    { key: 'product', label: 'Productos', render: (sale) => <div className="sale-product"><strong title={productsLabel(sale)}>{productsLabel(sale)}</strong><small>{unitsLabel(sale)}</small></div> },
    { key: 'status', label: 'Estado', render: (sale) => <span className={`sale-status status-${sale.status}`}>{saleStatusLabel(sale.status)}</span> },
    { key: 'price', label: 'Total', align: 'right', render: (sale) => <MoneyCell value={sale.total_collected ?? sale.product_sale_price} /> },
    { key: 'actions', label: 'Acciones', render: (sale) => (
      <RowActions>
        <Link aria-label="Ver detalle del pedido" className="icon-link" to={`/admin/ventas/${sale.id}`}><Eye size={14} /></Link>
        <Link aria-label="Editar pedido" className="icon-link" to={`/admin/ventas/${sale.id}/editar`}><Pencil size={14} /></Link>
        <button type="button" onClick={() => openStatusModal(sale)}>Estado</button>
      </RowActions>
    ) }
  ]

  return (
    <div className="admin-page ax-page sales-workspace">
      <AdminPageHeader
        title="Pedidos y ventas"

        actions={<Link className="primary-button" to="/admin/ventas/nueva"><Plus size={16} /> Crear pedido</Link>}
      />

      {error && <div className="error-box">{error}</div>}
      {message && <div className="toast">{message}</div>}

      <FilterToolbar
        actions={<button className="secondary-button" type="button" onClick={() => setAdvancedOpen((value) => !value)}>{advancedOpen ? 'Ocultar filtros' : 'Filtros avanzados'}</button>}
      >
        <div className="ax-quick-filters">
          {quickFilters.map(([key, label]) => <button type="button" key={key} onClick={() => applyQuick(key)}>{label}</button>)}
        </div>
        <label>Canal <select value={channel} onChange={e=>setChannel(e.target.value)}><option value="">Todos los canales</option><option>Revendedor</option><option>Mayorista</option><option>Cliente final</option><option>Web</option></select></label>
        <label className="ax-search-field"><Search size={15} /><input aria-label="Buscar ventas" placeholder="Pedido, cliente, teléfono o producto" value={filters.search} onChange={(e) => setFilter('search', e.target.value)} /></label>
      </FilterToolbar>

      {advancedOpen && (
        <form className="ax-filter-drawer" onSubmit={submitFilters}>
          <label>Desde<input type="date" value={filters.date_from} onChange={(e) => setFilter('date_from', e.target.value)} /></label>
          <label>Hasta<input type="date" value={filters.date_to} onChange={(e) => setFilter('date_to', e.target.value)} /></label>
          <label>Estado<select value={filters.status} onChange={(e) => setFilter('status', e.target.value)}><option value="">Todos</option>{OPERATIONAL_STATUSES.map((status) => <option key={status} value={status}>{saleStatusLabel(status)}</option>)}</select></label>
          <label>Revendedor<select value={filters.reseller_id} onChange={(e) => setFilter('reseller_id', e.target.value)}><option value="">Todos</option>{resellers.map((item) => <option key={item.id} value={item.id}>{item.reseller_code} - {item.full_name}</option>)}</select></label>
          <label>Producto<select value={filters.product_id} onChange={(e) => setFilter('product_id', e.target.value)}><option value="">Todos</option>{products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Ciudad<input value={filters.city} onChange={(e) => setFilter('city', e.target.value)} /></label>
          <button className="primary-button" type="submit">Aplicar</button>
          <button className="secondary-button" type="button" onClick={() => { setFilters(emptyFilters); load(emptyFilters) }}>Limpiar</button>
        </form>
      )}

      <div className="ax-compact-summary">
        <span>Ventas listadas <strong>{visibleSales.length}</strong></span>
        <span>Comisiones <strong>{formatGs(totals.commissions)}</strong></span>
        <span>Ganancia neta <strong>{formatGs(totals.net)}</strong></span>
      </div>

      <AdminDataTable columns={columns} rows={visibleSales} loading={loading} empty="Todavia no hay ventas cargadas." />

      {statusModalSale && (
        <div className="ax-modal-backdrop" role="presentation">
          <form className="ax-status-modal" onSubmit={changeStatus} role="dialog" aria-modal="true" aria-label="Cambiar estado del pedido">
            <header>
              <h2>Cambiar estado del pedido</h2>
              <button type="button" onClick={closeStatusModal} disabled={statusSaving}>Cerrar</button>
            </header>
            <div className="ax-status-modal-info">
              <div><span>Producto</span><strong>{statusModalSale.product_name_snapshot}</strong></div>
              <div><span>Cliente</span><strong>{statusModalSale.customer_display_name || '-'}</strong></div>
              <div><span>Estado actual</span><strong>{saleStatusLabel(statusModalSale.status)}</strong></div>
            </div>
            <label>Nuevo estado
              <select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} autoFocus>
                {OPERATIONAL_STATUSES.map((status) => <option key={status} value={status}>{saleStatusLabel(status)}</option>)}
                {statusModalSale.status === 'delivered_paid' && <option value="returned">Registrar devolucion</option>}
              </select>
            </label>
            {nextStatus === 'delivered_paid' && statusModalSale.status !== 'delivered_paid' && (
              <div className="form-grid">
                <label>Metodo de pago
                  <select value={statusPaymentMethod} onChange={(event) => setStatusPaymentMethod(event.target.value)} required>
                    <option value="cash">Efectivo</option>
                    <option value="transfer">Transferencia</option>
                    <option value="qr">QR</option>
                    <option value="card">Tarjeta</option>
                    <option value="other">Otro</option>
                  </select>
                </label>
                <label>Cuenta donde ingreso
                  <select value={statusAccountId} onChange={(event) => setStatusAccountId(event.target.value)} required>
                    <option value="">Seleccionar cuenta</option>
                    {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                  </select>
                </label>
                <div className="ax-readonly-field"><span>Monto</span><strong>{formatGs(statusModalSale.total_collected)}</strong></div>
              </div>
            )}
            {nextStatus === 'cancelled' && <CancellationFields reason={cancellationReason} onChange={setCancellationReason} />}
            <label>Nota adicional
              <textarea value={statusNote} onChange={(event) => setStatusNote(event.target.value)} placeholder="Opcional" />
            </label>
            <div className="ax-modal-actions">
              <button className="secondary-button" type="button" onClick={closeStatusModal} disabled={statusSaving}>Cancelar</button>
              <button className="primary-button" type="submit" disabled={statusSaving || nextStatus === statusModalSale.status}>
                {statusSaving ? 'Actualizando...' : 'Actualizar estado'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
