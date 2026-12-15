import { GuaraniInput } from '../components/GuaraniInput'
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { signOut } from '../lib/roles'
import { formatGs } from '../lib/utils'
import { RegisterTerminal, ClosedReceipts, ShiftTransfers, hasRegisterDraft } from './RegisterSales'
import { FullscreenButton } from '../components/FullscreenButton'

async function register(action='view',params={}) {
  const {data,error}=await supabase.rpc('cashier_register',{p_action:action,...params})
  if(error) throw error
  return data
}

export function Cashier() {
  const [turn,setTurn]=useState(null)
  const [amount,setAmount]=useState('')
  const [params, setParams] = useSearchParams()
  const order = /^[1-9]\d{0,15}$/.test(params.get('pedido') || '') ? params.get('pedido') : null
  const saleParams = id => ({ venta: id, ...(order ? { pedido: order } : {}) })
  const openingAmount = useRef(null)
  const [note,setNote]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [refreshCount, setRefreshCount] = useState(0)
  const [checking, setChecking] = useState(true)
  const [openKey,setOpenKey]=useState(()=>crypto.randomUUID())
  const navigate=useNavigate()
  const occupied = turn?.state === 'busy'
  useEffect(() => {
    let current = true
    setChecking(true)
    register()
      .then(data => {
        if (current) {
          setTurn(data)
          setMessage('')
        }
      })
      .catch(error => { if (current) setMessage(error.message) })
      .finally(() => { if (current) setChecking(false) })
    return () => { current = false }
  }, [refreshCount])

  useEffect(() => {
    if (!occupied) return
    const checkWhenVisible = () => {
      if (!document.hidden) setRefreshCount(count => count + 1)
    }
    const timer = window.setInterval(checkWhenVisible, 30000)
    document.addEventListener('visibilitychange', checkWhenVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', checkWhenVisible)
    }
  }, [occupied])
  async function act(action) {
    if(busy) return
    setBusy(true);setMessage('')
    try {
      if(action!=='view'){
        await register(action,{p_session:action==='open'?openKey:turn?.id,p_amount:amount===''?null:Number(amount),p_note:note})
        if(action==='open') setOpenKey(crypto.randomUUID())
        setAmount('');setNote('')
        setMessage(action==='open'?'Turno abierto.':'Cierre registrado.')
      }
      const next = await register()
      setTurn(next)
      if (action === 'open' && next.state === 'open') setParams(saleParams(next.id), { replace: true })
      if (action === 'close') setParams({}, { replace: true })
    } catch(e) {setMessage(e.message);try {setTurn(await register())}catch{/* conservar el aviso */}}
    finally {setBusy(false)}
  }
  const open=turn?.state==='open'
  if (open && params.get('venta') !== turn.id && (params.get('vista') !== 'turno' || hasRegisterDraft(turn.id))) {
    return <Navigate replace to={'?' + new URLSearchParams(saleParams(turn.id))} />
  }
  if (open && params.get('venta') === turn.id) {
    return <main><RegisterTerminal key={turn.id} turn={{...turn,order}}
      onRefresh={async () => {
        if (order) setParams({venta:turn.id},{replace:true})
        setTurn(await register())
      }}
      onBack={() => setParams({ vista: 'turno' }, { replace: true })} /></main>
  }
  function startSale() {
    if (open) setParams(saleParams(turn.id))
    else {
      setMessage('Ingresá el fondo inicial y abrí la caja para empezar la venta.')
      openingAmount.current?.focus()
    }
  }
  return <main className="cashier-workspace cam-workspace"><header><div><h1>Caja</h1><small>{turn?.account || 'Camaraza'}</small></div><div>
    <button type="button" className="primary-button pos-new-sale" disabled={!turn || occupied || busy} onClick={startSale}>Vender en mostrador</button>
    <button type="button" disabled={busy} onClick={()=>navigate('/ventas-web?reventa=1')}>Ventas web</button>
    <FullscreenButton/> <button disabled={busy} onClick={async()=>{if(open && !window.confirm('Tu turno seguirá abierto. ¿Cerrar sesión?'))return;await signOut();navigate('/admin/caja',{replace:true});window.location.reload()}}>Cerrar sesión</button></div></header>
    {message&&<p role="status">{message}</p>}
    {order && !open && <p role="status">Pedido #{order} pendiente de cobro. Abrí tu turno para revisar los productos y cobrar.</p>}
    {!turn ? <button disabled={checking} onClick={() => setRefreshCount(count => count + 1)}>{checking ? 'Consultando caja…' : 'Actualizar'}</button> : occupied ? (
      <section aria-labelledby="occupied-register">
        <h2 id="occupied-register">{turn.account} tiene un turno abierto</h2>
        <p>Pedile al operador que lo cierre con el efectivo contado. Administración también puede cerrarlo desde Caja diaria.</p>
        <p>Cuando se libere, acá vas a poder abrir tu turno y crear ventas.</p>
        <button type="button" disabled={checking} onClick={() => setRefreshCount(count => count + 1)}>
          {checking ? 'Consultando caja…' : 'Comprobar disponibilidad'}
        </button>
      </section>
    ) : <>
    <section><h2>{open?'Cerrar turno':'Abrir turno'}</h2>{open&&<p>Fondo inicial {formatGs(turn.opening)} · {turn.float ? 'Cobros en efectivo' : 'Movimientos netos'} {formatGs(turn.net)} · Esperado <strong>{formatGs(turn.expected)}</strong></p>}
    {open && <ShiftTransfers sessionId={turn.id}/>}
    <form onSubmit={e=>{e.preventDefault();act(open?'close':'open')}}><label>{open?'Efectivo contado al cierre':'Fondo de vuelto contado'} (Gs.)<GuaraniInput ref={openingAmount} required value={amount} onAmount={setAmount}/></label>
    {open&&amount!==''&&Number(amount)!==Number(turn.expected)&&<label>Diferencia {formatGs(Number(amount)-turn.expected)} · {turn.float ? 'Motivo del ajuste de efectivo' : 'Motivo'}<input required value={note} onChange={e=>setNote(e.target.value)}/></label>}
    <button className="primary-button" disabled={busy}>{open?'Registrar cierre':'Abrir caja'}</button></form></section></>}
    {turn && !open && <ClosedReceipts/>}</main>
}
