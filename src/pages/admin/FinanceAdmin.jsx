import { businessDate, shiftDate } from '../../lib/operationDates'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, RefreshCw, Repeat } from 'lucide-react'
import { AdminModal } from '../../components/AdminUX'
import { FinanceHeader } from './FinanceVisuals'
import { Accounts, Movements } from './FinanceLedger'
import { WalletDialog } from './AccountWallet'
import { accountsWithDrawers } from '../../lib/financeDesk'
import { getMonthlyFinancePlan } from '../../lib/monthlyFinanceApi'
import { monthlyFinanceSummary } from '../../lib/monthlyFinancePlan'
import { getFinancialAccounts, getDrawerFunds, getFinancialMovements } from '../../lib/adminFinanceApi'
import { formatGs } from '../../lib/utils'
import { getCollectionSettings, operationRpc } from '../../lib/operationApi'

const emptyAccount = { name: '', account_type: 'cash', bank_name: '', account_number: '', account_holder: '', initial_balance: 0, is_cash_account: true, sort_order: 0 }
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
  const [wallet,setWallet]=useState(null)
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
      await operationRpc('admin_manage_account_v2', { p_id: accountForm.id, p_action: 'edit', p_name: accountForm.name, p_bank_name: accountForm.bank_name || null })
      setAccountForm(emptyAccount)
      setModal('')
      setMessage('Cuenta guardada correctamente.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo guardar la cuenta.')
    } finally { setBusy(false) }
  }

  function openWallet(kind,id) {
    setError('')
    setMessage('')
    setWallet({kind,id})
  }
  function finishWallet(kind) {
    setWallet(null)
    setMessage(({adjust:'Saldo ajustado.',total:'Total ajustado.',move:'Transferencia registrada. El total se mantiene.',create:'Cuenta creada.'})[kind] || 'Movimiento registrado.')
    load()
  }

  return (<div className="admin-page ax-page finance-workspace cam-workspace fin-workspace">
    <div id="finance-desk">
      <FinanceHeader title={showMovements?'Movimientos':'Cuentas'} today={today}
        tools={<button className="plain" aria-label="Actualizar finanzas" title="Actualizar finanzas" disabled={loading||busy} onClick={load}><RefreshCw/></button>}>
        {showMovements&&<>
          <button className="outline" disabled={loading||loaded!==key||activeAccounts.length<2} onClick={()=>openWallet('move')}><Repeat/> Transferir</button>
          <button className="primary" disabled={loading||loaded!==key||!activeAccounts.length} onClick={()=>openWallet('movement')}><Plus/> Registrar movimiento</button>
        </>}
      </FinanceHeader>
      {loading&&<p role="status">Cargando datos financieros…</p>}
      {error&&!modal&&!accountAction&&<div className="error-box" role="alert">{error}</div>}
      {message&&<div role="status" className="notice">{message}</div>}
      {loaded===key && (showMovements?
        <Movements key={key} rows={movements} accounts={accounts} today={today} account={accountId} saleId={saleId} expenseId={expenseId}/>:
        <Accounts accounts={accounts} movements={movements} today={today} pending={pending}
          open={openWallet} loading={loading} onManage={setManage}/>)}
    </div>
    {wallet&&<WalletDialog initial={wallet} accounts={accounts} onClose={()=>setWallet(null)} onDone={finishWallet}
      onRefresh={()=>{setWallet(null);load()}}/>}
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
        open={modal === 'account'}
        title="Editar cuenta"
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
          <label>Banco<input value={accountForm.bank_name} onChange={(e) => setAccountForm((p) => ({ ...p, bank_name: e.target.value }))} /></label>
          {error&&<p className="error-box" role="alert">{error}</p>}
        </form>
      </AdminModal>
    </div>
  )
}
