import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownLeft, ArrowRight, ArrowRightLeft, ArrowUpRight, Banknote, Eye, EyeOff, Landmark, Minus,
  Pencil, Plus, Smartphone, Wallet
} from 'lucide-react'
import { AdminModal } from '../../components/AdminUX'
import { activeTotal, previewWallet, walletDraft, walletLabels } from '../../lib/accountWallet'
import { operationRpc } from '../../lib/operationApi'
import { movementFlow } from '../../lib/financeCharts'
import { joinTransfers } from '../../lib/financeDesk'
import { formatDatePy } from '../../lib/dateUtils'
import { gs, num } from './FinanceVisuals'
import './accountWallet.css'

const signs = n => (n>0?'+':n<0?'−':'')+gs(Math.abs(n))
const types={cash:'Efectivo',bank:'Banco',wallet:'Billetera',other:'Otra'}
const submitLabels={total:'Confirmar ajuste',adjust:'Confirmar ajuste',move:'Confirmar transferencia',create:'Crear cuenta'}
const waves=Array.from({length:39},(_,i)=>{
  const t=i/38
  return 'M-60 '+(165+t*25)+' C180 '+(28+196*t)+' 380 '+(445-210*t)+' '+(556-85*t)+' '+(203-180*t)+' S850 '+(145*t-45)+' 1090 '+(28+176*t)
})

function AccountMark({account}) {
  const bank = account.account_type==='bank'
  const name=(account.bank_name||account.name).toLowerCase()
  if(bank && /\bita[uú](?:\s|$)/.test(name))return <span className="mark itau" aria-hidden="true">Itaú</span>
  if(bank && /\bueno\b/.test(name))return <span className="mark ueno" aria-hidden="true">u.</span>
  const Icon=({cash:Banknote,bank:Landmark,wallet:Smartphone})[account.account_type]||Wallet
  return <span className={'mark '+account.account_type}><Icon aria-hidden="true"/></span>
}

export function AccountWallet({accounts,movements,today,hidden,hide,open,inspect,loading}) {
  const active=accounts.filter(a=>a.is_active)
  const total=activeTotal(active)
  const daily=(movements||[]).filter(m=>m.business_day===today)
  const flow=movementFlow(daily,today,today)
  const latest=joinTransfers(daily).slice(0,4)
  const safe=n=>hidden?'•••• Gs.':gs(n)
  const amount=n=>hidden?'•••• Gs.':movements?signs(n):'—'
  return <div id="cm-wallet">
    <section className="overview" aria-label="Resumen de saldos">
      <div className="note">
        <svg className="waves" aria-hidden="true" viewBox="0 0 980 205" preserveAspectRatio="none">
          <defs><linearGradient id="cm-wave-fade">{[[0,0],[.32,.14],[.61,1],[.79,.11],[1,.32]].map(([x,y])=>
            <stop key={x} offset={x} stopColor="currentColor" stopOpacity={y}/>)}</linearGradient></defs>
          <g fill="none" stroke="url(#cm-wave-fade)" strokeWidth=".8">{waves.map(d=><path key={d} d={d}/>)}</g>
        </svg>
        <div>
          <div className="money-head">Dinero total <button className="privacy" aria-label={hidden?'Mostrar importes':'Ocultar importes'} onClick={()=>hide(!hidden)}>{hidden?<EyeOff/>:<Eye/>}</button></div>
          <div className={'big-money'+(Math.abs(total)>=1e9?' large':'')} aria-live="polite">{hidden?'••••••':num(total)}<small>Gs.</small></div>
          <button className="edit-total" disabled={loading||!active.length} onClick={()=>open('total')}><Pencil/>Modificar total</button>
        </div>
        <div className="tally">
          <div><ArrowDownLeft/><span>Ingresos de hoy</span><b>{amount(flow.income)}</b></div>
          <div><ArrowUpRight/><span>Egresos de hoy</span><b>{amount(-flow.expense)}</b></div>
        </div>
      </div>
      <div className="quick">
        {[['in',Plus,'Agregar'],['out',Minus,'Quitar'],['move',ArrowRightLeft,'Transferir']].map(([kind,Icon,label])=>
          <button key={kind} aria-label={walletLabels[kind]} disabled={loading||active.length<(kind==='move'?2:1)} onClick={()=>open(kind)}>
            <span className={'orb '+kind}><Icon/></span><span>{label}{kind!=='move'&&<span className="long"> dinero</span>}</span>
          </button>)}
      </div>
    </section>
    <div className="cols">
      <section>
        <div className="section-head"><h2>Mis cuentas</h2><button disabled={loading} onClick={()=>open('create')}><Plus/> Nueva cuenta</button></div>
        <div className="accounts">
          {active.map(a=><div className="acc" key={a.id}>
            <AccountMark account={a}/>
            <div className="who">
              <Link to={'/admin/finanzas?vista=movimientos&cuenta='+a.id}><strong>{a.name}</strong></Link>
              <small>{a.legacyTurn?'Turno sin fondo separado':a.inDrawer?'Incluye '+safe(a.inDrawer)+' en caja':a.account_type==='cash'?'Tesorería':a.account_type==='bank'?'Cuenta bancaria':types[a.account_type]}</small>
            </div>
            <b className="acc-amount">{safe(a.current_balance)}</b>
            <button className="mini-edit" disabled={loading} aria-label={'Ajustar saldo de '+a.name} title="Ajustar saldo" onClick={()=>open('adjust',a.id)}><Pencil/></button>
          </div>)}
          {!active.length&&<p className="empty">Creá la primera cuenta para registrar tu saldo.</p>}
        </div>
      </section>
      <section>
        <div className="section-head"><h2>Movimientos de hoy</h2><Link to="/admin/finanzas?vista=movimientos">Ver todos <ArrowRight/></Link></div>
        <div className="timeline">
          {!latest.length&&<p className="empty">{movements?'Todavía no hay movimientos hoy.':'No se pudo consultar el historial. Actualizá para reintentar.'}</p>}
          {latest.map(m=>{
            const adjust=m.source_type==='wallet_adjustment'||m.movement_type==='opening_balance'
            const incoming=m.direction==='income'
            const kind=m.transfer_id?'move':adjust?'adjust':incoming?'in':'out'
            const Icon=({in:ArrowDownLeft,out:ArrowUpRight,move:ArrowRightLeft,adjust:Pencil})[kind]
            return <button className="entry" key={m.id} onClick={()=>inspect(m)}>
              <span className={'orb '+kind}><Icon/></span>
              <span className="who"><strong>{m.destination?'Transferencia':m.description||'Movimiento'}</strong>
                <small>{m.account?.name}{m.destination?' → '+m.destination.account?.name:''} · {formatDatePy(m.occurred_at,{timeStyle:'short'})}</small></span>
              <span className={'delta '+kind}>{hidden?'•••• Gs.':m.destination?gs(m.amount):signs((incoming?1:-1)*Number(m.amount))}</span>
            </button>
          })}
        </div>
      </section>
    </div>
  </div>
}

function WalletAmount({value,onChange,label}) {
  const input=useRef(null)
  function change(e){
    const el=e.target, raw=el.value
    if(!/^[0-9.]*$/.test(raw)){onChange(raw);return}
    const digits=raw.replaceAll('.','')
    const tail=raw.slice(el.selectionStart).replaceAll('.','').length
    onChange(digits)
    requestAnimationFrame(()=>{
      if(!input.current||input.current!==document.activeElement)return
      let offset=el.value.length
      for(let i=0;offset>0&&i<tail;)if(el.value[--offset]!=='.')i++
      el.setSelectionRange(offset,offset)
    })
  }
  return <label>{label}<span className="wallet-amount">
    <input ref={input} type="text" inputMode="numeric" maxLength={18} autoComplete="off" placeholder="0"
      aria-label={label} value={/^\d{1,12}$/.test(value)?num(value):value} onChange={change} onFocus={e=>e.target.select()}/>
    <b>Gs.</b>
  </span></label>
}

export function WalletDialog({initial,accounts,onClose,onDone,onRefresh}) {
  const [draft,setDraft]=useState(()=>walletDraft(initial.kind==='movement'?'in':initial.kind,accounts,initial.id))
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  const request=useRef(null)
  const active=accounts.filter(a=>a.is_active)
  const {kind}=draft
  const create=kind==='create', adjust=kind==='adjust', totalEdit=kind==='total', transfer=kind==='move'
  const {src,dest,current,total,newTotal,next,held,available,delta,error:invalid,action}=previewWallet(accounts,draft)
  const title=initial.kind==='movement'?'Registrar movimiento':walletLabels[kind]
  const amountLabel=totalEdit?'¿Cuánto tenés en total?':adjust?'Saldo real de '+src?.name:create?'Saldo inicial':
    transfer?'Monto a transferir':kind==='in'?'Monto a agregar':'Monto a quitar'
  const update=fields=>{
    setError('')
    setDraft(d=>{
      const next={...d,...fields}
      if(transfer && next.account===next.destination)next.destination=d.account
      return next
    })
  }
  const accountOptions=skip=>active.filter(a=>a.id!==skip).map(a=><option key={a.id} value={a.id}>{a.name}</option>)
  const amount=<WalletAmount label={amountLabel} value={draft.amount} onChange={amount=>update({amount})}/>
  async function submit(event) {
    event.preventDefault()
    if(lock.current||!action)return
    lock.current=true
    setBusy(true)
    setError('')
    try {
      const signature=JSON.stringify(action)
      if(request.current?.signature!==signature)request.current={signature,id:crypto.randomUUID()}
      await operationRpc('admin_record_wallet',{p_request_id:request.current.id,p_action:action})
      onDone(kind)
    } catch(err) {
      setError(err.message||'No se pudo confirmar. Revisá los movimientos antes de volver a intentar.')
    } finally {lock.current=false;setBusy(false)}
  }
  return <AdminModal open title={title} size="wallet" onClose={busy?undefined:onClose}>
    <form id="cm-wallet-action" onSubmit={submit}>
      <fieldset disabled={busy}>
        {['out','expense','movement'].includes(initial.kind)&&<label>Tipo de movimiento
          <select value={kind} onChange={e=>update({kind:e.target.value})}>
            {initial.kind==='movement'&&<option value="in">Ingreso</option>}
            <option value="out">Retiro de dinero</option><option value="expense">Gasto del negocio</option>
          </select>
        </label>}
        {create&&<>
          <label>Nombre de la cuenta<input maxLength={60} value={draft.name} placeholder="Ej. Banco Familiar" onChange={e=>update({name:e.target.value})}/></label>
          <label>Tipo de cuenta<select value={draft.type} onChange={e=>update({type:e.target.value})}>
            {Object.entries(types).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select></label>
          {draft.type==='bank'&&<label>Banco (opcional)<input maxLength={60} value={draft.bank} onChange={e=>update({bank:e.target.value})}/></label>}
        </>}
        {totalEdit&&amount}
        {!create&&!adjust&&<label>{totalEdit?'¿En qué cuenta se ajusta la diferencia?':transfer?'Desde':kind==='in'?'¿Dónde entra el dinero?':'¿De dónde sale el dinero?'}
          <select value={draft.account} onChange={e=>update({account:e.target.value})}>{accountOptions()}</select>
        </label>}
        {transfer&&<label>Hacia<select value={draft.destination} onChange={e=>update({destination:e.target.value})}>{accountOptions(draft.account)}</select></label>}
        {!totalEdit&&amount}
        {!create&&<label>Motivo (opcional)<input maxLength={180} value={draft.reason} placeholder={totalEdit||adjust?'Ej. Conteo de efectivo':kind==='out'?'Ej. Retiro personal':kind==='in'?'Ej. Aporte de capital':transfer?'Ej. Depósito en banco':'Ej. Alquiler'} onChange={e=>update({reason:e.target.value})}/></label>}
      </fieldset>
      <div className="recap" aria-live="polite">
        <div><span>{totalEdit||create?'Total actual':src?.name+' ahora'}</span><b>{gs(totalEdit||create?total:current)}</b></div>
        {held>0&&<div><span>Disponible fuera del turno</span><b>{gs(available)}</b></div>}
        {action&&<>
          {(adjust||totalEdit)&&<div><span>Diferencia</span><b className={delta<0?'neg':'pos'}>{signs(delta)}</b></div>}
          {!create&&<div><span>{src.name} después</span><b>{gs(next)}</b></div>}
          {transfer&&<div><span>{dest.name} después</span><b>{gs(Number(dest.current_balance)-delta)}</b></div>}
          <div className="final"><span>{transfer?'Total sin cambios':'Nuevo total'}</span><b>{gs(newTotal)}</b></div>
        </>}
      </div>
      {invalid&&draft.amount!==''&&(!create||draft.name)&&<p className="validation" role="status">{invalid}</p>}
      {error&&<div className="validation" role="alert">{error} <button type="button" onClick={onRefresh}>Actualizar saldos</button></div>}
      {(adjust||totalEdit)&&<p>Se registra como ajuste de saldo. La ganancia del día se mantiene.</p>}
      {kind==='out'&&<p>El retiro reduce tu saldo y mantiene la ganancia del día.</p>}
      {kind==='expense'&&<p>Este gasto también se descuenta de la ganancia del día.</p>}
      <div className="wallet-actions">
        <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancelar</button>
        <button type="submit" className={'primary-button '+kind} disabled={!action||busy}>{busy?'Guardando…':submitLabels[kind]||walletLabels[kind]}</button>
      </div>
    </form>
  </AdminModal>
}
