import { businessDate, shiftDate } from '../../lib/operationDates'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Plus, RefreshCw, Repeat } from 'lucide-react'
import { AdminModal } from '../../components/AdminUX'
import { FinanceHeader } from './FinanceVisuals'
import { Accounts, Movements } from './FinanceLedger'
import { accountsWithDrawers } from '../../lib/financeDesk'
import { getMonthlyFinancePlan } from '../../lib/monthlyFinanceApi'
import { monthlyFinanceSummary } from '../../lib/monthlyFinancePlan'
import { createAccountTransfer, createManualMovement, getFinancialAccounts, getDrawerFunds, getFinancialMovements, saveFinancialAccount } from '../../lib/adminFinanceApi'
import { formatGs } from '../../lib/utils'
import { getCollectionSettings, operationRpc } from '../../lib/operationApi'

const emptyAccount = { name: '', account_type: 'cash', bank_name: '', account_number: '', account_holder: '', initial_balance: 0, is_cash_account: true, sort_order: 0 }
const emptyMovement = { account_id: '', direction: 'income', amount: '', description: '', movement_type: '', reference: '' }
const emptyTransfer = { from_account_id: '', to_account_id: '', amount: '', description: '' }


export function FinanceAdmin() {
  const [params] = useSearchParams()
  const expenseId = params.get('gasto')
  const saleId = params.get('pedido')
  const showMovements = Boolean(saleId || expenseId || params.get('vista') === 'movimientos')

  const accountId=params.get('cuenta') || ''
  const key=JSON.stringify([showMovements,expenseId,saleId,accountId])
  const [loaded,setLoaded]=useState('')
  const [today,setToday]=useState(()=>businessDate())
  const [pending,setPending]=useState(null)
  const [manage,setManage]=useState(null)
  const [accounts, setAccounts] = useState([])
  const [movements, setMovements] = useState([])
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
  const generation=useRef(0)

  const load = useCallback(async () => {
    const token=++generation.current
    try {
      setLoading(true)

      const day=businessDate()
      const month=day.slice(0,7)
      const sinceDay=[month+'-01',shiftDate(day,-6)].sort()[0]
      const [accountRows, movementRows, settings, funds, plan] = await Promise.all([
        getFinancialAccounts(),
        showMovements ? getFinancialMovements({expenseId,saleId}) : getFinancialMovements({sinceDay}).catch(()=>null),
        showMovements ? null : getCollectionSettings(),
        getDrawerFunds(),
        showMovements ? null : getMonthlyFinancePlan(month).catch(()=>null)
      ])
      if(token!==generation.current) return
      setError('')
      setToday(day)
      setAccounts(accountsWithDrawers(accountRows,funds))
      setPending(plan?monthlyFinanceSummary(plan,month).pending:null)
      setMovements(movementRows?.map(r=>({...r,business_day:businessDate(r.occurred_at)}))??null)
      if(settings) setDefaults(settings)
      setLoaded(key)
    } catch (err) {
      if(token===generation.current) {setLoaded('');setError(err.message || 'No se pudieron cargar las finanzas.')}
    } finally {
      if(token===generation.current) setLoading(false)
    }
  }, [expenseId,saleId,showMovements,key])

  useEffect(() => { setMessage(''); load() }, [load])
  useEffect(() => {
    if (!message) return
    const timer=window.setTimeout(()=>setMessage(''),3500)
    return ()=>window.clearTimeout(timer)
  },[message])
  const activeAccounts=accounts.filter(a=>a.is_active)
  const closeModal=()=>{if(!busy){setError('');setModal('')}}
  const saveAccount = async (event) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      setError('')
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
    if (busy) return
    setBusy(true)
    try {
      setError('')
      await createManualMovement(movementForm)
      setMovementForm(emptyMovement)
      setModal('')
      setMessage('Movimiento registrado.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo registrar el movimiento.')
    } finally { setBusy(false) }
  }

  const saveTransfer = async (event) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      setError('')
      await createAccountTransfer(transferForm)
      setTransferForm(emptyTransfer)
      setModal('')
      setMessage('Transferencia registrada.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo registrar la transferencia.')
    } finally { setBusy(false) }
  }

  return (<div className="admin-page ax-page finance-workspace cam-workspace fin-workspace">
    <div id="finance-desk">
      <FinanceHeader title={showMovements?'Movimientos':'Cuentas'} today={today}
        tools={<button className="plain" aria-label="Actualizar finanzas" title="Actualizar finanzas" disabled={loading||busy} onClick={load}><RefreshCw/></button>}>
        <button className="outline" disabled={loading||loaded!==key} onClick={()=>{setError('');setModal('transfer')}}><Repeat/> Transferir</button>
        <button className="primary" disabled={loading||loaded!==key} onClick={()=>{setError('');setModal('movement')}}><Plus/> Registrar movimiento</button>
      </FinanceHeader>
      {loading&&<p role="status">Cargando datos financieros…</p>}
      {error&&!modal&&!accountAction&&<div className="error-box" role="alert">{error}</div>}
      {message&&<div role="status" className="notice">{message}</div>}
      {loaded===key && (showMovements?
        <Movements key={key} rows={movements} accounts={accounts} today={today} account={accountId} saleId={saleId} expenseId={expenseId}/>:
        <Accounts accounts={accounts} movements={movements} today={today} pending={pending}
          onAdd={()=>{setError('');setAccountForm(emptyAccount);setModal('account')}} onManage={setManage}/>)}
    </div>
    {manage&&<AdminModal open title={manage.name} onClose={()=>setManage(null)}>
      <div className="ax-drawer-form">
        <p>Saldo actual {formatGs(manage.current_balance)}</p>
        <button className="secondary-button" onClick={()=>{setAccountForm({...emptyAccount,...manage});setManage(null);setError('');setModal('account')}}>Editar cuenta</button>
        <button className="secondary-button" onClick={()=>{setAccountAction({account:manage,action:manage.is_active?'archive':'restore'});setManage(null);setError('')}}>{manage.is_active?'Archivar':'Restaurar'}</button>
        {Number(manage.movement_count)===0&&<button className="secondary-button" onClick={()=>{setAccountAction({account:manage,action:'delete'});setManage(null);setError('')}}>Eliminar cuenta</button>}
      </div>
    </AdminModal>}
    {!showMovements&&loaded===key&&
      <details className="ax-panel"><summary>Cuentas predeterminadas de cobro</summary>
        <form className="form-grid" onSubmit={async (event) => {
          event.preventDefault(); setBusy(true); setError('')
          try { await operationRpc('admin_set_collection_defaults', { p_cash_id: defaults.default_cash_account_id || null, p_transfer_id: defaults.default_transfer_account_id || null }); setMessage('Cuentas predeterminadas guardadas.') }
          catch (err) { setError(err.message) } finally { setBusy(false) }
        }}>
          {[['default_cash_account_id', 'Efectivo', 'cash'], ['default_transfer_account_id', 'Transferencia', 'bank']].map(([field, label, type]) => <label key={field}>{label}<select value={defaults[field] || ''} onChange={(e) => setDefaults((prev) => ({ ...prev, [field]: e.target.value }))}><option value="">Sin predeterminada</option>{activeAccounts.filter((a) => a.account_type === type).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>)}
          <button className="primary-button" disabled={busy}>Guardar predeterminadas</button>
        </form>
      </details>}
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

      <AdminModal
        open={modal === 'movement'}
        title="Registrar movimiento"
        onClose={busy?undefined:closeModal}
        footer={(
          <>
            <button className="secondary-button" type="button" disabled={busy} onClick={closeModal}>Cancelar</button>
            <button className="primary-button" disabled={busy} type="submit" form="finance-movement-form">{movementForm.direction === 'income' ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />} Registrar movimiento</button>
          </>
        )}
      >
        <form id="finance-movement-form" className="ax-modal-form-grid" onSubmit={saveMovement}>
          <label>Cuenta<select value={movementForm.account_id} onChange={(e) => setMovementForm((p) => ({ ...p, account_id: e.target.value }))} required><option value="">Seleccionar</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label>Tipo<select value={movementForm.direction} onChange={(e) => setMovementForm((p) => ({ ...p, direction: e.target.value }))}><option value="income">Ingreso</option><option value="expense">Egreso</option></select></label>
          <label>Monto<input type="number" min="1" value={movementForm.amount} onChange={(e) => setMovementForm((p) => ({ ...p, amount: e.target.value }))} required /></label>
          <label>Descripción<input value={movementForm.description} onChange={(e) => setMovementForm((p) => ({ ...p, description: e.target.value }))} required /></label>
          {error&&<p className="error-box" role="alert">{error}</p>}
        </form>
      </AdminModal>

      <AdminModal
        open={modal === 'transfer'}
        title="Transferir entre cuentas"
        onClose={busy?undefined:closeModal}
        footer={(
          <>
            <button className="secondary-button" type="button" disabled={busy} onClick={closeModal}>Cancelar</button>
            <button className="primary-button" disabled={busy} type="submit" form="finance-transfer-form"><Repeat size={16} /> Transferir</button>
          </>
        )}
      >
        <form id="finance-transfer-form" className="ax-modal-form-grid" onSubmit={saveTransfer}>
          <label>Cuenta origen<select value={transferForm.from_account_id} onChange={(e) => setTransferForm((p) => ({ ...p, from_account_id: e.target.value }))} required><option value="">Seleccionar</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label>Cuenta destino<select value={transferForm.to_account_id} onChange={(e) => setTransferForm((p) => ({ ...p, to_account_id: e.target.value }))} required><option value="">Seleccionar</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label>Monto<input type="number" min="1" value={transferForm.amount} onChange={(e) => setTransferForm((p) => ({ ...p, amount: e.target.value }))} required /></label>
          <label>Descripción opcional<input value={transferForm.description} onChange={(e) => setTransferForm((p) => ({ ...p, description: e.target.value }))} /></label>
          {transferForm.from_account_id && <div className="ax-readonly-field"><span>Saldo origen</span><strong>{formatGs(activeAccounts.find((account) => account.id === transferForm.from_account_id)?.current_balance || 0)}</strong></div>}
          {error&&<p className="error-box" role="alert">{error}</p>}
        </form>
      </AdminModal>

      <AdminModal
        open={modal === 'account'}
        title={accountForm.id ? 'Editar cuenta' : 'Nueva cuenta financiera'}
        onClose={busy?undefined:closeModal}
        footer={(
          <>
            <button className="secondary-button" type="button" disabled={busy} onClick={closeModal}>Cancelar</button>
            <button className="primary-button" disabled={busy} type="submit" form="finance-account-form">Guardar cuenta</button>
          </>
        )}
      >
        <form id="finance-account-form" className="ax-modal-form-grid" onSubmit={saveAccount}>
          <label>Nombre<input value={accountForm.name} onChange={(e) => setAccountForm((p) => ({ ...p, name: e.target.value }))} required /></label>
          <label>Tipo<select disabled={Boolean(accountForm.id)} value={accountForm.account_type} onChange={(e) => setAccountForm((p) => ({ ...p, account_type: e.target.value, is_cash_account: e.target.value === 'cash' }))}><option value="cash">Caja efectivo</option><option value="bank">Banco</option><option value="wallet">Billetera</option><option value="other">Otra</option></select></label>
          <label>Saldo inicial<input disabled={Boolean(accountForm.id)} type="number" min="0" value={accountForm.initial_balance} onChange={(e) => setAccountForm((p) => ({ ...p, initial_balance: e.target.value }))} /></label>
          <label>Banco<input value={accountForm.bank_name} onChange={(e) => setAccountForm((p) => ({ ...p, bank_name: e.target.value }))} /></label>
          {error&&<p className="error-box" role="alert">{error}</p>}
        </form>
      </AdminModal>
    </div>
  )
}
