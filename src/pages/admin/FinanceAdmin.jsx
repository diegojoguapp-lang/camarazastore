import { matchesWords } from '../../lib/recordSearch'
import { businessDate } from '../../lib/operationDates'
import { saleCode } from '../../lib/businessOperations'
import { formatDatePy } from '../../lib/dateUtils'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Landmark, Plus, Repeat, Search } from 'lucide-react'
import { AdminDataTable, AdminModal, AdminPageHeader, FilterToolbar, MoneyCell } from '../../components/AdminUX'
import { AccountIdentity, AccountsOverview, FinanceTabs, FlowChart } from './FinanceVisuals'
import { movementFlow } from '../../lib/financeCharts'
import { createAccountTransfer, createManualMovement, getFinancialAccounts, getDrawerFunds, getFinancialDashboard, getFinancialMovements, saveFinancialAccount } from '../../lib/adminFinanceApi'
import { formatGs } from '../../lib/utils'
import { getCollectionSettings, operationRpc } from '../../lib/operationApi'

const emptyAccount = { name: '', account_type: 'cash', bank_name: '', account_number: '', account_holder: '', initial_balance: 0, is_cash_account: true, sort_order: 0 }
const emptyMovement = { account_id: '', direction: 'income', amount: '', description: '', movement_type: '', reference: '' }
const emptyTransfer = { from_account_id: '', to_account_id: '', amount: '', description: '' }

const movementNames = {opening_balance:'Saldo inicial',sale_income:'Cobro de venta',commission_payment:'Pago de comisión',expense:'Gasto',cash_adjustment:'Ajuste de caja',manual_income:'Ingreso manual',manual_expense:'Egreso manual',purchase_payment:'Pago de compra',transfer_in:'Transferencia recibida',transfer_out:'Transferencia enviada',reversal:'Reversión'}
function pairTransfers(rows) {
  const incoming = new Map(rows.filter(row => row.transfer_id && row.movement_type === 'transfer_in').map(row => [row.transfer_id,row]))
  const paired = new Set(rows.filter(row => row.movement_type === 'transfer_out' && incoming.has(row.transfer_id)).map(row => row.transfer_id))
  return rows.filter(row => !(row.movement_type === 'transfer_in' && paired.has(row.transfer_id))).map(row => row.movement_type === 'transfer_out' && paired.has(row.transfer_id) ? {...row, destination:incoming.get(row.transfer_id)} : row)
}

export function FinanceAdmin() {
  const [params] = useSearchParams()
  const expenseId = params.get('gasto')
  const saleId = params.get('pedido')
  const showMovements = Boolean(saleId || expenseId || params.get('vista') === 'movimientos')
  const [dashboard, setDashboard] = useState({})
  const [accounts, setAccounts] = useState([])
  const [movements, setMovements] = useState([])
  const [filters, setFilters] = useState({ search: '', account_id: '', direction: '' })
  const [period,setPeriod] = useState({from:'',to:'',source:''})
  const [accountForm, setAccountForm] = useState(emptyAccount)
  const [movementForm, setMovementForm] = useState(emptyMovement)
  const [transferForm, setTransferForm] = useState(emptyTransfer)
  const [modal, setModal] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [defaults, setDefaults] = useState({})
  const [busy, setBusy] = useState(false)
  const [accountAction, setAccountAction] = useState(null)
  const [accountScope, setAccountScope] = useState('active')
  const generation=useRef(0)

  const load = useCallback(async () => {
    const token=++generation.current
    try {
      setLoading(true)
      const [dashboardData, accountRows, movementRows, settings, funds] = await Promise.all([
        getFinancialDashboard().catch(() => ({})),
        getFinancialAccounts(),
        showMovements ? getFinancialMovements({expenseId, saleId}) : [], getCollectionSettings(), getDrawerFunds()
      ])
      if(token!==generation.current) return
      setError('')
      setDashboard(dashboardData || {})
      const assigned = new Map(funds.map(fund => [fund.account_id, fund]))
      setAccounts(accountRows.map(account => {
        const fund = assigned.get(account.id)
        return {...account, current_balance:fund?.account_total ?? account.current_balance, inDrawer:Number(fund?.in_drawer || 0), legacyTurn:fund?.uses_float === false}
      }))
      setMovements(movementRows.map(r=>({...r,business_day:businessDate(r.occurred_at)})))
      setDefaults(settings)
    } catch (err) {
      if(token===generation.current) setError(err.message || 'No se pudieron cargar las finanzas.')
    } finally {
      if(token===generation.current) setLoading(false)
    }
  }, [expenseId,saleId,showMovements])

  useEffect(() => { load() }, [load])

  const activeAccounts = accounts.filter((account) => account.is_active)
  const visibleAccounts = accounts.filter(a=>accountScope==='all' || (accountScope==='active' ? a.is_active : !a.is_active))
  const visibleMovements = useMemo(()=>{
    const scoped = movements.filter(r=>(!filters.account_id || r.account_id===filters.account_id) &&
      (!filters.direction || r.direction===filters.direction) &&
      (!period.from || r.business_day>=period.from) && (!period.to || r.business_day<=period.to) &&
      (!period.source || (r.transfer_id ? 'transfer' : r.source_type==='pos_split' ? 'sale' : r.source_type)===period.source))
    return pairTransfers(scoped).filter(r=>matchesWords([r.sale_number && saleCode(r),r.movement_operator,r.order_creator,r.description,
      r.reference,r.account?.name,r.destination?.account?.name,r.amount,movementNames[r.movement_type]].join(' '),filters.search))
  },[movements,filters,period])
  const flow = useMemo(()=>movementFlow(visibleMovements,period.from,period.to),[visibleMovements,period.from,period.to])
  const totals = useMemo(() => ({
    money: accounts.filter((account) => account.is_active).reduce((sum, account) => sum + Number(account.current_balance || 0), 0)
  }), [accounts])

  const saveAccount = async (event) => {
    event.preventDefault()
    try {
      setError('')
      setBusy(true)
      if (accountForm.id) await operationRpc('admin_manage_account_v2', { p_id: accountForm.id, p_action: 'edit', p_name: accountForm.name, p_bank_name: accountForm.bank_name || null })
      else await saveFinancialAccount(accountForm)
      setAccountForm(emptyAccount)
      setModal('')
      setMessage('Cuenta guardada correctamente.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo guardar la cuenta.')
    } finally { setBusy(false) }
  }

  const saveMovement = async (event) => {
    event.preventDefault()
    try {
      setError('')
      await createManualMovement(movementForm)
      setMovementForm(emptyMovement)
      setModal('')
      setMessage('Movimiento registrado.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo registrar el movimiento.')
    }
  }

  const saveTransfer = async (event) => {
    event.preventDefault()
    try {
      setError('')
      await createAccountTransfer(transferForm)
      setTransferForm(emptyTransfer)
      setModal('')
      setMessage('Transferencia registrada.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo registrar la transferencia.')
    }
  }

  const movementColumns = [
    { key: 'date', label: 'Fecha y operador', render: row => <div className="desk-cell"><time dateTime={row.occurred_at}>{formatDatePy(row.occurred_at,{dateStyle:'short',timeStyle:'medium'})}</time><small>{row.movement_operator}</small></div> },
    { key: 'type', label: 'Tipo', render: (row) => row.destination ? 'Transferencia interna' : movementNames[row.movement_type] || row.movement_type },
    { key: 'description', label: 'Descripción' },
    { key: 'account', label: 'Cuenta', render: (row) => row.destination ? row.account.name + ' → ' + row.destination.account.name : row.account?.name || '-' },
    { key: 'income', label: 'Entrada', align: 'right', render: (row) => (row.direction === 'income' || row.destination) ? <span className={row.transfer_id ? '' : 'finance-income'}>{!row.transfer_id && '+ '}<MoneyCell value={row.amount} /></span> : '-' },
    { key: 'expense', label: 'Salida', align: 'right', render: (row) => row.direction === 'expense' ? <span className={row.transfer_id ? '' : 'finance-expense'}>{!row.transfer_id && '− '}<MoneyCell value={row.amount} /></span> : '-' },
    { key: 'source', label: 'Origen', render: row => row.sale_number ? <div><Link to={'/admin/ventas/'+row.source_id}>{saleCode(row)}</Link><br/><small>Creado {formatDatePy(row.order_created_at,{dateStyle:'short',timeStyle:'medium'})} · {row.order_creator}</small></div> : ({manual:'Manual',sale:'Venta',transfer:'Entre cuentas',expense:'Gasto',purchase:'Compra',cash_session:'Turno de caja',commission_payment:'Comisiones'})[row.source_type] || row.source_type }
  ]

  return (
    <div className="admin-page ax-page finance-workspace cam-workspace fin-workspace">
      <AdminPageHeader title={showMovements ? 'Movimientos' : 'Cuentas'} actions={showMovements && <>
        <button className="secondary-button" type="button" onClick={() => setModal('transfer')}><Repeat size={14}/> Transferir</button>
        <button className="primary-button" type="button" onClick={() => setModal('movement')}><Plus size={14}/> Registrar movimiento</button>
      </>}/>
      <div className="fin-view-bar"><FinanceTabs current={showMovements?'Movimientos':'Cuentas'}/></div>
      {error && <div className="error-box">{error}</div>}
      {message && <div className="toast">{message}</div>}

      {loading && <p role="status">Cargando datos financieros…</p>}
      {!loading && !error && (showMovements ? <FlowChart flow={flow}/> : <AccountsOverview accounts={activeAccounts} dashboard={dashboard} total={totals.money}/>)}

      {!showMovements && <><section className="fin-paper fin-accounts">
        <div className="fin-section-head"><h2>Cuentas del negocio</h2><button className="secondary-button" onClick={() => {setAccountForm(emptyAccount);setModal('account')}}><Landmark size={14}/> Nueva cuenta</button></div>
        <label className="finance-account-filter">Mostrar cuentas<select value={accountScope} onChange={(e) => setAccountScope(e.target.value)}><option value="active">Activas</option><option value="archived">Archivadas</option><option value="all">Todas</option></select></label>
        <div className="ax-account-grid fin-account-grid">
          {visibleAccounts.map((account) => (
            <div className="ax-account-card" key={account.id}>
              <AccountIdentity account={account}/>
              <b className="fin-account-amount">{formatGs(account.current_balance)}</b>
              {account.legacyTurn && <small>Turno abierto con el arqueo anterior. El fondo separado comienza en la próxima apertura.</small>}
              {account.is_cash_account && !account.legacyTurn && <dl className="treasury-split"><div><dt>Disponible en tesorería</dt><dd>{formatGs(Number(account.current_balance)-account.inDrawer)}</dd></div><div><dt>En turnos con fondo</dt><dd>{formatGs(account.inDrawer)}</dd></div></dl>}
              <div className="ax-actions">
                <button className="secondary-button" onClick={() => { setAccountForm({ ...emptyAccount, ...account }); setModal('account') }}>Editar</button>
                <button className="secondary-button" onClick={() => setAccountAction({ account, action: account.is_active ? 'archive' : 'restore' })}>{account.is_active ? 'Archivar' : 'Restaurar'}</button>
                {Number(account.movement_count) === 0 && <button className="secondary-button" onClick={() => setAccountAction({ account, action: 'delete' })}>Eliminar</button>}
              </div>
            </div>
          ))}
        </div>
        {!loading && !visibleAccounts.length && <p className="fin-empty">Sin cuentas en esta selección.</p>}
      </section>

      <details className="ax-panel"><summary>Cuentas predeterminadas de cobro</summary>
        <form className="form-grid" onSubmit={async (event) => {
          event.preventDefault(); setBusy(true); setError('')
          try { await operationRpc('admin_set_collection_defaults', { p_cash_id: defaults.default_cash_account_id || null, p_transfer_id: defaults.default_transfer_account_id || null }); setMessage('Cuentas predeterminadas guardadas.') }
          catch (err) { setError(err.message) } finally { setBusy(false) }
        }}>
          {[['default_cash_account_id', 'Efectivo', 'cash'], ['default_transfer_account_id', 'Transferencia', 'bank']].map(([field, label, type]) => <label key={field}>{label}<select value={defaults[field] || ''} onChange={(e) => setDefaults((prev) => ({ ...prev, [field]: e.target.value }))}><option value="">Sin predeterminada</option>{activeAccounts.filter((a) => a.account_type === type).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>)}
          <button className="primary-button" disabled={busy}>Guardar predeterminadas</button>
        </form>
      </details></>}
      <AdminModal open={Boolean(accountAction)} title={accountAction ? `${({ archive: 'Archivar', restore: 'Restaurar', delete: 'Eliminar' })[accountAction.action]} cuenta` : ''} onClose={() => !busy && setAccountAction(null)} footer={<button className="primary-button" disabled={busy} onClick={async () => {
        setBusy(true); setError('')
        try { await operationRpc('admin_manage_account_v2', { p_id: accountAction.account.id, p_action: accountAction.action }); setAccountAction(null); setMessage('Cuenta actualizada.'); await load() }
        catch (err) { setError(err.message) } finally { setBusy(false) }
      }}>{busy ? 'Guardando...' : 'Confirmar'}</button>}>
        <p>{accountAction?.account.name}</p>
        {accountAction?.action === 'archive' && <p>El historial se conserva. Saldo actual: {formatGs(accountAction.account.current_balance)}. No se podra usar para nuevos cobros.</p>}
        {accountAction?.action === 'delete' && <p>Solo se elimina si no tiene operaciones ni relaciones registradas.</p>}
        {error && <div className="error-box" role="alert">{error}</div>}
      </AdminModal>
      {showMovements && <>
      <section className="fin-paper fin-history"><div className="fin-section-head"><h2>Historial de movimientos</h2>
        {!loading && <span>{visibleMovements.length} {visibleMovements.length===1?'movimiento':'movimientos'}</span>}</div>
      <FilterToolbar>
        <label className="ax-search-field"><Search size={15} /><input placeholder="Buscar movimientos" value={filters.search} onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))} /></label>
        <label>Cuenta<select value={filters.account_id} onChange={(e) => setFilters((p) => ({ ...p, account_id: e.target.value }))}><option value="">Todas</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
        <label>Tipo de flujo<select value={filters.direction} onChange={(e) => setFilters((p) => ({ ...p, direction: e.target.value }))}><option value="">Todas</option><option value="income">Ingresos</option><option value="expense">Egresos</option></select></label>
        <button className="secondary-button" type="button" disabled={loading} onClick={load}>Actualizar</button>
      </FilterToolbar>

      <details className="desk-disclosure"><summary>Período y origen</summary><div className="desk-filters">
        <label>Desde<input type="date" max={period.to || undefined} value={period.from} onChange={e=>setPeriod({...period,from:e.target.value})}/></label>
        <label>Hasta<input type="date" min={period.from || undefined} value={period.to} onChange={e=>setPeriod({...period,to:e.target.value})}/></label>
        <label>Origen<select value={period.source} onChange={e=>setPeriod({...period,source:e.target.value})}><option value="">Todos</option>
          {Object.entries({sale:'Venta',transfer:'Entre cuentas',expense:'Gasto',purchase:'Compra',cash_session:'Turno de caja',commission_payment:'Comisiones',manual:'Manual'}).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      </div></details>
      {expenseId && <p>Movimiento del gasto seleccionado · <Link to="/admin/finanzas?vista=movimientos">Ver todos</Link></p>}
      {saleId && <p>Cobros del pedido seleccionado · <Link to="/admin/finanzas?vista=movimientos">Ver todos</Link></p>}
      <AdminDataTable columns={movementColumns} rows={visibleMovements} loading={loading} empty="Sin movimientos para esta búsqueda." />
      </section>

      </>}
      <AdminModal
        open={modal === 'movement'}
        title="Registrar movimiento"
        onClose={() => setModal('')}
        footer={(
          <>
            <button className="secondary-button" type="button" onClick={() => setModal('')}>Cancelar</button>
            <button className="primary-button" type="submit" form="finance-movement-form">{movementForm.direction === 'income' ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />} Registrar movimiento</button>
          </>
        )}
      >
        <form id="finance-movement-form" className="ax-modal-form-grid" onSubmit={saveMovement}>
          <label>Cuenta<select value={movementForm.account_id} onChange={(e) => setMovementForm((p) => ({ ...p, account_id: e.target.value }))} required><option value="">Seleccionar</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label>Tipo<select value={movementForm.direction} onChange={(e) => setMovementForm((p) => ({ ...p, direction: e.target.value }))}><option value="income">Ingreso</option><option value="expense">Egreso</option></select></label>
          <label>Monto<input type="number" min="1" value={movementForm.amount} onChange={(e) => setMovementForm((p) => ({ ...p, amount: e.target.value }))} required /></label>
          <label>Descripcion<input value={movementForm.description} onChange={(e) => setMovementForm((p) => ({ ...p, description: e.target.value }))} required /></label>
        </form>
      </AdminModal>

      <AdminModal
        open={modal === 'transfer'}
        title="Transferir entre cuentas"
        onClose={() => setModal('')}
        footer={(
          <>
            <button className="secondary-button" type="button" onClick={() => setModal('')}>Cancelar</button>
            <button className="primary-button" type="submit" form="finance-transfer-form"><Repeat size={16} /> Transferir</button>
          </>
        )}
      >
        <form id="finance-transfer-form" className="ax-modal-form-grid" onSubmit={saveTransfer}>
          <label>Cuenta origen<select value={transferForm.from_account_id} onChange={(e) => setTransferForm((p) => ({ ...p, from_account_id: e.target.value }))} required><option value="">Seleccionar</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label>Cuenta destino<select value={transferForm.to_account_id} onChange={(e) => setTransferForm((p) => ({ ...p, to_account_id: e.target.value }))} required><option value="">Seleccionar</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label>Monto<input type="number" min="1" value={transferForm.amount} onChange={(e) => setTransferForm((p) => ({ ...p, amount: e.target.value }))} required /></label>
          <label>Descripcion opcional<input value={transferForm.description} onChange={(e) => setTransferForm((p) => ({ ...p, description: e.target.value }))} /></label>
          {transferForm.from_account_id && <div className="ax-readonly-field"><span>Saldo origen</span><strong>{formatGs(activeAccounts.find((account) => account.id === transferForm.from_account_id)?.current_balance || 0)}</strong></div>}
        </form>
      </AdminModal>

      <AdminModal
        open={modal === 'account'}
        title={accountForm.id ? 'Editar cuenta' : 'Nueva cuenta financiera'}
        onClose={() => setModal('')}
        footer={(
          <>
            <button className="secondary-button" type="button" onClick={() => setModal('')}>Cancelar</button>
            <button className="primary-button" disabled={busy} type="submit" form="finance-account-form">Guardar cuenta</button>
          </>
        )}
      >
        <form id="finance-account-form" className="ax-modal-form-grid" onSubmit={saveAccount}>
          <label>Nombre<input value={accountForm.name} onChange={(e) => setAccountForm((p) => ({ ...p, name: e.target.value }))} required /></label>
          <label>Tipo<select disabled={Boolean(accountForm.id)} value={accountForm.account_type} onChange={(e) => setAccountForm((p) => ({ ...p, account_type: e.target.value, is_cash_account: e.target.value === 'cash' }))}><option value="cash">Caja efectivo</option><option value="bank">Banco</option><option value="wallet">Billetera</option><option value="other">Otra</option></select></label>
          <label>Saldo inicial<input disabled={Boolean(accountForm.id)} type="number" min="0" value={accountForm.initial_balance} onChange={(e) => setAccountForm((p) => ({ ...p, initial_balance: e.target.value }))} /></label>
          <label>Banco<input value={accountForm.bank_name} onChange={(e) => setAccountForm((p) => ({ ...p, bank_name: e.target.value }))} /></label>
        </form>
      </AdminModal>
    </div>
  )
}
