import { useEffect,useState } from 'react'
import { AdminModal } from '../../components/AdminUX'
import { getFinancialAccounts } from '../../lib/adminFinanceApi'
import { getExpenseCategories } from '../../lib/adminExpensesApi'
import { assignPlanPayment,setMonthlyPayment } from '../../lib/monthlyFinanceApi'
import { formatGs } from '../../lib/utils'
import { operationRange } from '../../lib/operationDates'

export function CommitmentPayment({item,month,data,undo,onClose,onSaved}) {
  const [source,setSource]=useState(()=>data.entries.some(e=>!e.item_key && Number(e.amount)===item.pending)?'existing':'new')
  const [form,setForm]=useState({account:'',category:'',day:month===data.today.slice(0,7)?data.today:operationRange('month',month+'-01').to})
  const [choices,setChoices]=useState(null)
  const [entryId,setEntryId]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const entries=data.entries.filter(e=>e.item_key===item.item_key)
  const unassigned=data.entries.filter(e=>!e.item_key)
  const managed=entries.filter(e=>e.kind==='expense' && data.insights.managed.includes(e.id))
  const managedTotal=managed.reduce((s,e)=>s+Number(e.amount),0)
  useEffect(()=>{
    if (undo) return
    let active=true
    Promise.all([getFinancialAccounts(),getExpenseCategories()]).then(([accounts,categories])=>{
      if(active)setChoices({accounts:accounts.filter(a=>a.is_active),categories})
    }).catch(()=>{if(active)setError('No se pudieron consultar las cuentas o categorías. Cerrá y volvé a abrir el pago.')})
    return ()=>{active=false}
  },[undo])
  function field(key,value){setForm(prev=>({...prev,[key]:value}))}
  async function submit(e) {
    e.preventDefault()
    if(busy)return
    setBusy(true);setError('')
    try {
      if(!undo && source==='existing') {
        const chosen=unassigned.find(row=>row.kind+':'+row.id===entryId)
        if(!chosen) throw new Error('Elegí un egreso registrado.')
        await assignPlanPayment(chosen,item)
      } else await setMonthlyPayment(month,item,entries,!undo,form)
      await onSaved(undo?'Estado del compromiso actualizado.':source==='existing'?'Egreso vinculado al compromiso.':'Pago registrado en la cuenta y en el compromiso.')
    }catch(err){setError(err.message);setBusy(false)}
  }
  return <AdminModal open title={(undo?'Corregir pago · ':'Marcar como pagado · ')+item.name} onClose={busy?undefined:onClose}>
    <form className="ax-drawer-form" onSubmit={submit}>
    {undo?<p>{managed.length?'Se anulará el pago de '+formatGs(managedTotal)+' creado desde esta lista. Se revertirá el egreso en la cuenta y se conservarán los demás pagos vinculados.':
      'Se desvincularán los pagos de este mes por '+formatGs(item.paid)+'. Los egresos originales seguirán registrados en sus cuentas y el compromiso volverá a quedar pendiente.'}</p>:
    <><p>Quedan <b>{formatGs(item.pending)}</b> por pagar.</p>
    <label>Cómo registrar el pago<select value={source} onChange={e=>setSource(e.target.value)}>
      <option value="new">Registrar un egreso en una cuenta</option><option value="existing">Vincular un egreso ya registrado</option></select></label>
    {source==='existing'?<label>Egreso del mes<select required value={entryId} onChange={e=>setEntryId(e.target.value)}><option value="">Elegí un egreso</option>
      {unassigned.map(e=><option key={e.kind+e.id} value={e.kind+':'+e.id}>{e.day} · {e.description} · {formatGs(e.amount)}</option>)}</select>
      {!unassigned.length && <small>No hay egresos sin asignar en este mes.</small>}</label>:
    <><label>Cuenta de pago<select required value={form.account} onChange={e=>field('account',e.target.value)}><option value="">Elegí la cuenta</option>
      {choices?.accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label>Categoría del gasto<select required value={form.category} onChange={e=>field('category',e.target.value)}><option value="">Elegí la categoría</option>
      {choices?.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Fecha de pago<input required type="date" min={month+'-01'} max={month===data.today.slice(0,7)?data.today:operationRange('month',month+'-01').to}
        value={form.day} onChange={e=>field('day',e.target.value)}/></label>
      <small>Este registro descuenta el saldo de la cuenta seleccionada. Si ya cargaste el gasto, elegí vincularlo.</small></>}</>}
      {error && <p className="error-box" role="alert">{error}</p>}
      <button className="primary-button" disabled={busy || (!undo && source==='new' && !choices)}>{busy?'Guardando…':undo?(managed.length?'Anular pago del plan':'Desvincular pagos'):source==='new'?'Registrar pago':'Vincular egreso'}</button>
    </form></AdminModal>
}
