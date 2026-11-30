import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { signOut } from '../lib/roles'
import { formatGs } from '../lib/utils'

async function register(action='view',params={}) {
  const {data,error}=await supabase.rpc('cashier_register',{p_action:action,...params})
  if(error) throw error
  return data
}

export function Cashier() {
  const [turn,setTurn]=useState(null)
  const [amount,setAmount]=useState('')
  const [order,setOrder]=useState('')
  const [sale,setSale]=useState(null)
  const [note,setNote]=useState('')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [openKey,setOpenKey]=useState(()=>crypto.randomUUID())
  const navigate=useNavigate()
  useEffect(()=>{register().then(setTurn).catch(e=>setMessage(e.message))},[])
  async function act(action) {
    if(busy) return
    setBusy(true);setMessage('')
    try {
      const data=await register(action,{p_session:action==='open'?openKey:turn?.id,p_order:Number(order.replace(/^PED-?/i,''))||null,p_amount:action==='collect'?sale.amount:(amount===''?null:Number(amount)),p_note:note})
      if(action==='lookup') setSale(data)
      else {
        if(action==='open') setOpenKey(crypto.randomUUID())
        setSale(null);setAmount('');setOrder('');setNote('')
        setMessage(({open:'Turno abierto.',collect:'Pedido entregado y cobrado.',close:'Cierre registrado.'})[action] || '')
      }
      setTurn(await register())
    } catch(e) {setMessage(e.message);setSale(null);try {setTurn(await register())}catch{/* conservar el aviso */}}
    finally {setBusy(false)}
  }
  const open=turn?.state==='open'
  return <main className="cashier-workspace"><header><div><small>Camaraza · Caja de cobro</small><h1>{turn?.account || 'Caja'}</h1></div><button disabled={busy} onClick={async()=>{await signOut();navigate('/login')}}>Cerrar sesión</button></header>
    {message&&<p role="status">{message}</p>}
    {!turn?<button disabled={busy} onClick={()=>act('view')}>Actualizar</button>:turn.state==='busy'?<p>Hay un turno abierto por otro operador.</p>:<>
    {open&&<section><h2>Cobrar un pedido para retiro</h2><form onSubmit={e=>{e.preventDefault();act('lookup')}}><label>Número de pedido<input required value={order} onChange={e=>{setOrder(e.target.value);setSale(null)}} placeholder="PED-000123"/></label><button disabled={busy}>Buscar pedido</button></form>
    {sale&&<div><p>{sale.product} · Pedido {sale.number}</p><button className="primary-button" disabled={busy} onClick={()=>act('collect')}>Confirmar retiro y cobrar {formatGs(sale.amount)} en efectivo</button></div>}</section>}
    <section><h2>{open?'Cerrar turno':'Abrir turno'}</h2>{open&&<p>Fondo inicial {formatGs(turn.opening)} · Movimientos netos {formatGs(turn.net)} · Esperado <strong>{formatGs(turn.expected)}</strong></p>}
    <form onSubmit={e=>{e.preventDefault();act(open?'close':'open')}}><label>{open?'Efectivo contado al cierre':'Fondo inicial contado'} (Gs.)<input required type="number" min="0" step="1" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    {open&&amount!==''&&Number(amount)!==Number(turn.expected)&&<label>Diferencia {formatGs(Number(amount)-turn.expected)} · Motivo<input required value={note} onChange={e=>setNote(e.target.value)}/></label>}
    <button className="primary-button" disabled={busy}>{open?'Registrar cierre':'Abrir caja'}</button></form></section></>}</main>
}
