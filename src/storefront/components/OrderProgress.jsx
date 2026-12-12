import { useEffect, useState, useRef } from 'react'
import { PackageCheck, ChevronRight, RefreshCw, X, Check } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export function OrderProgress({tracking,onForget}){
  const dialog=useRef(null)
  const [state,set]=useState(null)
  const [attempt,refresh]=useState(0)
  const [open,show]=useState(false)
  useEffect(()=>{
    if(!open)return
    let live=true
    set(null)
    supabase.rpc('retail_order_progress',{p_key:tracking}).then(({data,error})=>{
      if(!live)return
      if(data?.stage){
        try{
          const last=JSON.parse(localStorage.getItem('camaraza.store.lastRequest'))
          if(last?.key===tracking)localStorage.removeItem('camaraza.store.lastRequest')
        }catch{/* Optional storage */}
      }
      set(error?{error:true}:data||{stage:'pending'})
    },()=>{if(live)set({error:true})})
    return ()=>{live=false}
  },[tracking,attempt,open])
  const pickup=state?.fulfillment==='pickup'
  const steps=['Solicitud pendiente','Pedido confirmado','En preparación',pickup?'Retirado':'Entregado']
  if(state?.stage==='registered')steps[1]='Pedido registrado'
  if(state?.stage==='out_for_delivery')steps[2]='En camino'
  const index=({pending:0,registered:1,confirmed:1,preparing:2,out_for_delivery:2,delivered:3})[state?.stage]
  const special=({cancelled:'Pedido cancelado',returned:'Pedido devuelto',failed:'Entrega pendiente de coordinación'})[state?.stage]
  return <div className="sf-tracking">
    <button onClick={()=>{show(true);dialog.current.showModal()}}><PackageCheck size={19}/>Seguir mi pedido<ChevronRight size={17}/></button>
    <dialog ref={dialog} onClose={()=>show(false)} aria-label="Estado de mi pedido">
      <header><strong>Mi pedido {state?.number?'PED-'+String(state.number).padStart(6,'0'):''}</strong><button aria-label="Cerrar" onClick={()=>dialog.current.close()}><X/></button></header>
      <h2 role="status">{!state?'Consultando…':state.error?'No pudimos consultar el estado':special||steps[index]}</h2>
      {index===0&&<p>Si todavía no enviaste el mensaje en WhatsApp, hacelo para que podamos confirmar tu pedido.</p>}
      {index>0&&index<3&&<p>{pickup?'Te avisaremos por WhatsApp cuando puedas retirar.':'Coordinamos el envío por WhatsApp.'}</p>}
      {index!==undefined&&<ol>{steps.map((step,i)=><li key={step} aria-current={i===index?'step':undefined}><span>{i<=index?<Check size={17}/>:i+1}</span>{step}</li>)}</ol>}
      <button className="sf-primary-button" disabled={!state} onClick={()=>refresh(n=>n+1)}><RefreshCw size={16}/>Actualizar estado</button>
      <button className="sf-text-button" onClick={()=>{if(window.confirm('¿Quitar este seguimiento del dispositivo? El pedido seguirá igual.')){dialog.current.close();onForget()}}}>Quitar seguimiento de este dispositivo</button>
    </dialog>
  </div>
}
