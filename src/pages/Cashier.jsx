import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { signOut } from '../lib/roles'
import { formatGs } from '../lib/utils'
import { RegisterSales, ClosedReceipts } from './RegisterSales'
import { FullscreenButton } from '../components/FullscreenButton'

async function register(action='view',params={}) {
  const {data,error}=await supabase.rpc('cashier_register',{p_action:action,...params})
  if(error) throw error
  return data
}

export function Cashier() {
  const [turn,setTurn]=useState(null)
  const [amount,setAmount]=useState('')
  const [saleInProgress,setSaleInProgress]=useState(false)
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
      setTurn(await register())
    } catch(e) {setMessage(e.message);try {setTurn(await register())}catch{/* conservar el aviso */}}
    finally {setBusy(false)}
  }
  const open=turn?.state==='open'
  return <main className="cashier-workspace"><header><div><h1>Caja</h1><small>{turn?.account || 'Camaraza'}</small></div><div><FullscreenButton/> <button disabled={busy||saleInProgress} onClick={async()=>{await signOut();navigate('/admin/caja',{replace:true});window.location.reload()}}>Cerrar sesión</button></div></header>
    {message&&<p role="status">{message}</p>}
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
    {open&&<RegisterSales key={turn.id} turn={turn} onLock={setSaleInProgress} onRefresh={async()=>setTurn(await register())}/>}
    <section><h2>{open?'Cerrar turno':'Abrir turno'}</h2>{open&&<p>Fondo inicial {formatGs(turn.opening)} · Movimientos netos {formatGs(turn.net)} · Esperado <strong>{formatGs(turn.expected)}</strong></p>}
    <form onSubmit={e=>{e.preventDefault();act(open?'close':'open')}}><label>{open?'Efectivo contado al cierre':'Fondo inicial contado'} (Gs.)<input required type="number" min="0" step="1" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    {open&&amount!==''&&Number(amount)!==Number(turn.expected)&&<label>Diferencia {formatGs(Number(amount)-turn.expected)} · Motivo<input required value={note} onChange={e=>setNote(e.target.value)}/></label>}
    <button className="primary-button" disabled={busy||saleInProgress}>{open?'Registrar cierre':'Abrir caja'}</button></form></section></>}
    {turn && !open && <ClosedReceipts/>}</main>
}
