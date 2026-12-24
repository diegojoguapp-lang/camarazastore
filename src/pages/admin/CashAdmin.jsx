import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { AdminDataTable, AdminMetric, AdminPageHeader, DateCell, MoneyCell } from '../../components/AdminUX'
import { closeCashSession, getCashSessions, openCashSession } from '../../lib/adminFinanceApi'
import { operationRpc } from '../../lib/operationApi'
import { businessDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { GuaraniInput } from '../../components/GuaraniInput'
import { FullscreenButton } from '../../components/FullscreenButton'
import { RegisterTerminal, ShiftTransfers } from '../RegisterSales'
import { AdminOrderSearch } from '../RegisterOrders'
import { FlexibleSale } from '../../components/FlexibleSale'
import { saleCode } from '../../lib/businessOperations'

const emptyForm = { financial_account_id: '', counted_balance: '', register_difference: false, notes: '' }

export function CashAdmin({ operatorId }) {
  const [params, setParams] = useSearchParams()
  const openingAccount = useRef(null)
  const [accounts, setAccounts] = useState([])
  const [sessions, setSessions] = useState([])
  const [dayAccounts, setDayAccounts] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [closeForm, setCloseForm] = useState({ counted_balance: '', register_difference: false, notes: '' })
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    try {
      setLoading(true)
      const [accountRows, sessionRows] = await Promise.all([
        operationRpc('admin_cash_day_v2', { p_day: businessDate() }),
        getCashSessions()
      ])
      setAccounts(accountRows.filter((account) => account.is_active && account.is_cash_account))
      setSessions(sessionRows)
      setDayAccounts(accountRows)
    } catch (err) {
      setError(err.message || 'No se pudo cargar caja.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const openSessions = sessions.filter(session => session.status === 'open')
  const selectedId = params.get('venta') || params.get('caja')
  const openSession = openSessions.find(session => session.id === selectedId)
    || openSessions.find(session => session.opened_by === operatorId)
    || openSessions[0]
  const ownTurn = Boolean(operatorId && openSession?.opened_by === operatorId)
  const selectedOpenAccount = accounts.find((account) => account.id === form.financial_account_id)
  const expectedOpenBalance = Number(selectedOpenAccount?.current_balance || 0)
  const expectedCloseBalance = openSession?.uses_float ? openSession.drawer?.in_drawer : openSession?.account?.current_balance ?? openSession?.expected_closing_balance ?? 0
  const countedCloseBalance = Number(closeForm.counted_balance || 0)
  const closeDifference = closeForm.counted_balance === '' || expectedCloseBalance == null ? null : countedCloseBalance - expectedCloseBalance
  const cashDay = dayAccounts.filter((a) => a.is_cash_account && (!openSession || a.id === openSession.financial_account_id))
  const income = cashDay.reduce((sum, a) => sum + Number(a.day_income), 0)
  const expense = cashDay.reduce((sum, a) => sum + Number(a.day_expense), 0)

  const submitOpen = async (event) => {
    event.preventDefault()
    try {
      setError('')
      await openCashSession(form)
      setForm(emptyForm)
      setMessage('Caja abierta.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo abrir la caja.')
    }
  }

  function startSale() {
    if (ownTurn) {
      setParams({ venta: openSession.id })
    } else if (openSession) {
      setMessage('El mostrador usa el turno de otro operador. Podés usar «+ Venta rápida» o «Cobrar pedido» con tu usuario.')
    } else {
      setParams({ venta: 'nueva', ...(params.has('pedido') ? { pedido:params.get('pedido') } : {}) })
      setMessage('Elegí la caja e ingresá el efectivo inicial para empezar la venta.')
      openingAccount.current?.focus()
    }
  }

  function saved(result) {
    setError('')
    setMessage(saleCode({sale_number:result.number}) + ' guardado.' + (result.invoice_warning?' La factura quedó pendiente.':''))
    return load()
  }

  const submitClose = async (event) => {
    event.preventDefault()
    try {
      setError('')
      await closeCashSession({ ...closeForm, session_id: openSession.id })
      setCloseForm({ counted_balance: '', register_difference: false, notes: '' })
      setMessage('Caja cerrada.')
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo cerrar la caja.')
    }
  }

  const columns = [
    { key: 'opened', label: 'Apertura', render: (row) => <DateCell value={row.opened_at} /> },
    { key: 'account', label: 'Cuenta', render: (row) => row.account?.name || '-' },
    { key: 'opening', label: 'Fondo de apertura', align: 'right', render: (row) => <MoneyCell value={row.opening_counted_balance} /> },
    { key: 'closing', label: 'Diferencia cierre', align: 'right', render: (row) => row.status === 'closed' ? <MoneyCell value={row.closing_difference} /> : '-' },
    { key: 'status', label: 'Estado', render: (row) => row.status === 'open' ? 'Abierto' : 'Cerrado' }
  ]

  if (ownTurn && !params.has('pedido') && !params.has('caja') && params.get('venta') !== openSession.id) {
    return <Navigate replace to={'?venta=' + openSession.id} />
  }
  if (ownTurn && (params.get('venta') === openSession.id || params.get('pedido'))) {
    return <RegisterTerminal admin key={openSession.id} turn={{ id: openSession.id, account: openSession.account?.name, accountId:openSession.financial_account_id, order: params.get('pedido') }}
      onRefresh={load} onBack={() => setParams({ caja: openSession.id }, { replace: true })} />
  }
  return (
    <div className="admin-page ax-page register-shift cam-workspace">
      <AdminPageHeader eyebrow="Finanzas" title={`Turnos de caja · ${formatDatePy(businessDate())}`} actions={<>
        <FlexibleSale label="+ Venta rápida" className="primary-button pos-new-sale" onSaved={saved}
          defaults={ownTurn ? {financial_account_id:openSession.financial_account_id} : {}}/>
        <button type="button" className="secondary-button" disabled={loading} onClick={startSale}>Vender en mostrador</button>
        <FullscreenButton/><Link className="secondary-button" to="/admin">Volver al panel</Link>
      </>}/>
      {openSessions.length > 1 && <label>Turno de caja
        <select value={openSession.id} onChange={event => {
          setCloseForm({ counted_balance: '', register_difference: false, notes: '' })
          setMessage('')
          setParams({ caja: event.target.value })
        }}>{openSessions.map(session => <option key={session.id} value={session.id}>{session.account?.name}</option>)}</select>
      </label>}
      {error && <div className="error-box">{error}</div>}
      {message && <div className="toast">{message}</div>}
      {!ownTurn && <p className="register-admin-warning">Sin turno propio podés registrar ventas y cobros. Los movimientos que necesiten revisión quedarán pendientes de regularización.</p>}
      <AdminOrderSearch key={params.get('pedido')} initialOrder={params.get('pedido')} onSaved={saved}
        accountId={ownTurn ? openSession.financial_account_id : undefined}/>

      <div className="ax-metric-grid">
        <AdminMetric label="Estado" value={openSession ? 'Abierta' : 'Cerrada'} featured />
        <AdminMetric label="Saldo inicial del dia" value={<MoneyCell value={cashDay.reduce((sum, a) => sum + Number(a.day_opening_balance || 0), 0)} />} />
        <AdminMetric label="Ingresos del dia" value={<MoneyCell value={income} />} />
        <AdminMetric label="Egresos del dia" value={<MoneyCell value={expense} />} />
        <AdminMetric label="Movimientos" value={cashDay.reduce((sum, a) => sum + Number(a.day_count), 0)} />
      </div>

      <section className="ax-panel">
        <h2>{openSession ? 'Cerrar turno' : 'Abrir caja'}</h2>
        {!accounts.length && !openSession ? (
          <div className="ax-empty-state-pro">
            <strong>Todavia no configuraste una cuenta de efectivo.</strong>
            <p>Crea una cuenta financiera de tipo Caja/Efectivo para comenzar a utilizar Caja diaria.</p>
            <Link className="primary-button" to="/admin/finanzas">Crear cuenta</Link>
          </div>
        ) : !openSession ? (
          <form className="cash-session-card cash-session-card-pro" onSubmit={submitOpen}>
            <label>Cuenta de caja<select ref={openingAccount} value={form.financial_account_id} onChange={(e) => setForm((p) => ({ ...p, financial_account_id: e.target.value }))} required><option value="">Seleccionar</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
            <div className="cash-readout"><span>Efectivo disponible en tesorería</span><strong><MoneyCell value={expectedOpenBalance} /></strong></div>
            <label>Fondo de vuelto a entregar<GuaraniInput value={form.counted_balance} onAmount={value => setForm(previous => ({...previous, counted_balance:value}))} required /></label>
            <button className="primary-button" type="submit">Abrir caja</button>
          </form>
        ) : (
          <form className="cash-session-card cash-session-card-pro" onSubmit={submitClose}>
            <div className="ax-readonly-field"><span>Cuenta abierta</span><strong>{openSession.account?.name}</strong></div>
            <div className="cash-readout"><span>Efectivo esperado al cierre</span><strong>{expectedCloseBalance == null ? 'Actualizá el turno' : <MoneyCell value={expectedCloseBalance} />}</strong></div>
            <label>Efectivo contado<GuaraniInput value={closeForm.counted_balance} onAmount={value => setCloseForm(previous => ({...previous, counted_balance:value}))} required /></label>
            <div className={`cash-readout ${Number(closeDifference || 0) < 0 ? 'negative' : ''}`}><span>Diferencia</span><strong>{closeDifference === null ? '-' : <MoneyCell value={closeDifference} />}</strong></div>
            {openSession.uses_float ? <>
              <p>Fondo entregado <MoneyCell value={openSession.opening_counted_balance}/> · Cobros en efectivo <MoneyCell value={openSession.drawer?.cash_sales}/></p>
              {closeDifference !== null && closeDifference !== 0 && <label>Motivo del ajuste por diferencia<input required value={closeForm.notes} onChange={e=>setCloseForm(p=>({...p,notes:e.target.value}))}/></label>}
            </> : (<label className="checkbox-label"><input type="checkbox" checked={closeForm.register_difference} onChange={(e) => setCloseForm((p) => ({ ...p, register_difference: e.target.checked }))} /> Registrar diferencia como ajuste</label>)}
            {expectedCloseBalance == null && <button type="button" onClick={load}>Actualizar turno</button>}
            <button className="primary-button" type="submit" disabled={expectedCloseBalance == null}>Cerrar turno</button>
          </form>
        )}
      </section>


      {openSession && <ShiftTransfers sessionId={openSession.id}/>}
      <AdminDataTable columns={columns} searchLabel="Buscar turno por fecha, cuenta o estado" searchText={r=>[r.account?.name,formatDatePy(r.opened_at),r.opened_at,r.status === 'open' ? 'Abierto' : 'Cerrado'].join(' ')} rows={sessions} loading={loading} empty="Todavia no hay sesiones de caja." />
    </div>
  )
}
