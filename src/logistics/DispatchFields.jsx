import { useEffect, useState } from 'react'
import { Identity } from '../components/Billing'
import { businessDate, shiftDate } from '../lib/operationDates'
import { contactLink } from '../lib/resellerContact'
import { supabase } from '../lib/supabase'
import { External, MapField } from './ui'
import { atLeast, cityLabel, compact, dayLabel, deliverySlotAvailable, money, slotTimes } from './model'
import '../styles/order-flows.css'

export function useOptions(){
 const [data,set]=useState({zones:[]})
 useEffect(()=>{
   let active=true, request=0
   async function read(){
    const n=++request
    const {data,error}=await supabase.rpc('dispatch_options')
    if(active && n===request)set(error||!data?{zones:[],error:'No pudimos consultar los horarios. Actualizá para reintentar.'}:data)
   }
   read()
   const timer=setInterval(read,45000)
   window.addEventListener('focus',read)
   return ()=>{active=false;clearInterval(timer); window.removeEventListener('focus',read)}
 },[])
 return data
}
export const findZone=(opts,city)=>opts.zones.find(z=>compact(z.city)===compact(city||''))
export function City({city,opts,choose,showTariff=true,disabled=false}){
 const z=findZone(opts,city)
 return <><label>Ciudad<select required disabled={disabled} value={z?.city||''} onChange={e=>choose(e.target.value,findZone(opts,e.target.value))}>
 <option value="">Elegí tu ciudad</option>{opts.zones.map(x=><option key={x.city} value={x.city}>{cityLabel(x.city)}</option>)}</select></label>
 {showTariff&&z&&<strong>Zona {z.zone} · Envío {money(z.price)}</strong>}
 {opts.error?<p role="alert">{opts.error}</p>:opts.now&&!opts.zones.length?<p>Sin ciudades habilitadas. Consultá al local o elegí otra modalidad.</p>:null}</>
}
export function Schedule({f,opts,change,express=false,refNumber}){
 const zone=findZone(opts,f.city)
 const [request,setRequest]=useState('')
 const now=opts.now||new Date().toISOString(),today=businessDate(now)
 const ok=(day,k)=>deliverySlotAvailable(zone,day,k,now)
 const delivery=['delivery','express'].includes(f.service)
 const next=f.service==='shipping'&&f.day&&!atLeast(f.day,'13:00',now,0)&&shiftDate(today,1)
 const available=Object.entries(slotTimes).filter(([key])=>ok(f.day,key))
 const link=contactLink(['Hola, ¿pueden entregar en '+cityLabel(f.city||'mi ciudad')+' el '+dayLabel(f.day)+'?', request||[f.start,f.end].filter(Boolean).join(' a '),refNumber].filter(Boolean).join(' · '))
 return <div className="lg-stack">
 <div className="lg-row">{[0,1].map(n=><button type="button" key={n} aria-pressed={f.day===shiftDate(today,n)} onClick={()=>change({day:shiftDate(today,n),slot:''})}>{n?'Mañana':'Hoy'}</button>)}</div>
 <label>{delivery?'Día de entrega':f.service==='shipping'?'Día de despacho':'Día de retiro'}<input type="date" required min={today} max={shiftDate(today,30)} value={f.day} onChange={e=>change({day:e.target.value,slot:''})}/></label>
 {f.service==='shipping'&&<p>Recibimos encomiendas hasta las 13:00. {next&&'Cerrado para esta fecha.'}</p>}
 {f.service==='delivery'&&zone&&<>
   <div className="lg-row" role="group" aria-label="Horario de entrega">
     <button type="button" aria-pressed={!f.slot} onClick={()=>change({slot:''})}>Coordinar después</button>
     {available.map(([key,times])=><button type="button" key={key} aria-pressed={f.slot===key}
       onClick={()=>change({slot:key})}>{times.join(' a ')}</button>)}
   </div>
   {!f.slot?<small>Horario por coordinar. Podés guardar la venta ahora y acordar la hora con el repartidor después.</small>
    :!ok(f.day,f.slot)?<p role="alert">Ese turno ya no está disponible. Elegí «Coordinar después» para mantener la fecha.</p>
    :<small>Horario elegido para este pedido. Podés volver a «Coordinar después».</small>}
 </>}
 {next&&<button type="button" onClick={()=>change({day:next,slot:''})}>Siguiente fecha disponible · {dayLabel(next)}</button>}
 {delivery&&express&&zone&&<><button type="button" aria-pressed={f.service==='express'} onClick={()=>change({service:f.service==='express'?'delivery':'express',slot:''})}>{f.service==='express'?'Volver a delivery':'Consultar Express'}</button>
 {f.service==='express'&&<><small>Hasta 5 horas, con 90 minutos de anticipación. Revisá y aceptá la cotización en Mis ventas.</small>
 <div className="lg-two">{['start','end'].map(k=><label key={k}>{k==='start'?'Desde':'Hasta'}<input type="time" required value={f[k]} onChange={e=>change({[k]:e.target.value})}/></label>)}</div></>}</>}
 {delivery&&link&&<details><summary>¿Tu cliente necesita otro horario?</summary>
 <label>Horario solicitado<input value={request} onChange={e=>setRequest(e.target.value)} placeholder="Ej. entre 12 y 14"/></label>
 <External href={link}>Consultar horario por WhatsApp</External><small>Consultar no reserva el turno.</small></details>}
 </div>
}
export function References({value='',change,required=true}){
 const list=(value||'').split('\n')
 return <fieldset className="lg-stack"><legend>Referencias para llegar</legend>{list.map((line,i)=><div className="cz-ref" key={i}>
 <input aria-label={'Referencia '+(i+1)} required={required} value={line} maxLength={350} placeholder={i?'Enfrente hay un colectivo':'Portón negro'} onChange={e=>{list[i]=e.target.value;change(list.join('\n'))}}/>
 {i>0&&<button type="button" aria-label="Subir referencia" onClick={()=>{list.splice(i,1);list.splice(i-1,0,line);change(list.join('\n'))}}>↑</button>}
 {list.length>1&&<button type="button" aria-label="Quitar referencia" onClick={()=>change(list.filter((_,n)=>n!==i).join('\n'))}>×</button>}</div>)}
 <button type="button" disabled={!list.at(-1).trim()||value.length>=350} onClick={()=>change(value+'\n')}>+ Otra referencia</button>
 <small>{value.length} / 350 caracteres</small></fieldset>
}
export function Recipient({f,change}){
 const address=['delivery','express'].includes(f.service)
 return <div className="lg-stack">
 {address&&<><label>Barrio o dirección<input required minLength={2} maxLength={100} value={f.district||''} onChange={e=>change({district:e.target.value})}/></label>
 <MapField value={f.map||''} onChange={map=>change({map})}/>
 <References value={f.reference||''} change={reference=>change({reference})}/></>}
 {!f.personal&&<><label>{f.service==='pickup'?'Si retira otra persona, nombre':'Si recibe otra persona, nombre'}<input value={f.recipient||''} minLength={2} maxLength={100} required={!!f.contact} onChange={e=>change({recipient:e.target.value})}/></label>
 {(f.recipient||f.contact)&&<label>Celular de esa persona<input type="tel" required minLength={8} maxLength={25} value={f.contact||''} onChange={e=>change({contact:e.target.value})}/></label>}</>}
 </div>
}
export function Invoice({f,change}){
 return <div className="lg-stack"><label>¿Necesita factura?<select required value={f.invoice||''} onChange={e=>change({invoice:e.target.value,buyer:null})}>
 <option value="">Elegí una opción</option><option value="no">No</option><option value="yes">Sí, completar datos</option></select></label>
 {f.invoice==='yes'&&<Identity value={f.buyer||{type:'ci'}} change={buyer=>change({buyer})}/>}</div>
}
export function Pickup({personal,change}){
 return <div className="lg-stack"><label>¿Quién retira?<select value={personal?'self':'client'} onChange={e=>change(e.target.value==='self')}><option value="client">Retira el cliente</option><option value="self">Retiro yo y entrego a mi cliente</option></select></label>
 {personal&&<p className="lg-alert">Pagás solo la base. Tu ganancia la cobrás directamente a tu cliente y no se incluye en la liquidación semanal.</p>}</div>
}
