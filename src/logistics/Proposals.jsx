import { useState } from 'react'
import { Link } from 'react-router-dom'
import { contactLink } from '../lib/resellerContact'
import { code, dayLabel, mapsUrl, money, service, slotTimes, total, wa } from './model'
import { External } from './ui'

const labels={pending:'Pendiente de aprobación',approved:'Aprobada',rejected:'Rechazada',revise:'Corregir solicitud'}
const when=f=>[f.personal?'Retiro del revendedor':service[f.service],f.city,dayLabel(f.day),f.service==='express'?[f.start,f.end].join(' a '):f.service==='delivery'?(slotTimes[f.slot]?.join(' a ')||'Horario por coordinar'):null].filter(Boolean).join(' · ')
function details(f){
 const charge=i=>f.personal?i.base:i.price
 const amount=total(f.items,i=>charge(i)*i.quantity),sum=amount+Number(f.fee||0)
 return [when(f),...f.items.map(i=>i.quantity+' × '+i.name+' · '+money(charge(i))+' = '+money(i.quantity*charge(i))),
 'Productos '+money(amount)+' · Envío '+(f.service==='shipping'?'en destino':money(f.fee))+' · Total '+money(sum),
 f.service==='express'?'Express pendiente de cotización':'',
 f.transfer?'Transferencia por verificar '+money(f.transfer):'',sum>f.transfer?'Efectivo '+money(sum-f.transfer):'','Saldo pendiente '+money(sum)].filter(Boolean)
}
export function requestText(q){return ['Hola, soy '+(q.seller||'revendedor de Camaraza')+'. ¿Me confirman si pueden atender la solicitud SOL-'+q.ref+'?', ...details(q.payload),'Revisar y confirmar en Camaraza',window.location.origin+'/admin/logistica?solicitud='+q.id].join('\n')
}
export function ShareRequest({q}){
 const [copy,set]=useState(false)
 const text=requestText(q)
 const link=contactLink(text)
 return <div className="lg-stack">{link?<External href={link}>Reabrir WhatsApp</External>:<small>Copiá el mensaje para comunicarte con el local.</small>}
 <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(text);set('ok')}catch{set('select')}}}>{copy==='ok'?'Mensaje copiado':'Copiar mensaje'}</button>
 {copy==='select'&&<textarea readOnly onFocus={e=>e.target.select()} value={text}/>}</div>
}
function Proposal({q,b,admin,focus}){
 const [note,set]=useState('')
 const f=q.payload
 const status=labels[q.state]+(q.number?' · '+code(q.number):'')
 const reply=wa(q.sellerPhone,'Hola, '+q.seller+'. Tu solicitud SOL-'+q.ref+' · '+status+'. '+(q.reason||'Podés ver el seguimiento en Mis ventas.'))
 async function decide(a){
 if(a!=='approve'&&!note.trim())return b.setError('Escribí qué debe corregir o por qué se rechaza.')
 if(!window.confirm('SOL-'+q.ref+' · '+f.name+' · '+({approve:'¿Confirmar y reservar los productos?',revise:'¿Pedir correcciones?',reject:'¿Rechazar la solicitud?'})[a]))return
 await b.act(a,{id:q.id,updated:q.updated,note:a==='approve'?'':note},a==='approve'?'Pedido confirmado. Revisá Preparación.':'Respuesta guardada.')
 }
 return <details className="lg-box" open={focus||undefined}>
 <summary>SOL-{q.ref} · {admin?q.seller+' · ':''}{f.name} · {dayLabel(f.day)} <strong>{status}</strong></summary>
 <div className="lg-stack">
 {q.reason&&<p className="lg-alert">{q.reason}</p>}
 {details(f).map((l,i)=><div key={i}>{l}</div>)}
 {f.personal&&<strong>Ganancia por cuenta propia · {money(total(f.items,i=>(i.price-i.base)*i.quantity))} · Sin comisión semanal</strong>}
 <p>{f.name} · {f.phone} {f.recipient&&' · Recibe '+f.recipient+' '+f.contact}</p>
 {f.map&&<External href={mapsUrl(f.map)}>Ver ubicación</External>}
 <p style={{whiteSpace:'pre-line'}}>{[f.district,f.reference,f.carrier,f.document,f.note].filter(Boolean).join('\n')}</p>
 <p>{f.invoice==='yes'?'Factura · '+f.buyer?.name+' · '+f.buyer?.document:'Sin factura'} {f.payer&&' · Titular '+f.payer} {f.tender?' · Paga con '+money(f.tender):''}</p>
 {admin&&q.state==='pending'&&<fieldset disabled={b.busy} className="lg-stack">
 <button className="primary" onClick={()=>decide('approve')}>Confirmar y enviar a preparación</button>
 <label>Motivo para corregir o rechazar<textarea value={note} maxLength={400} onChange={e=>set(e.target.value)}/></label>
 <div className="lg-row"><button onClick={()=>decide('revise')}>Pedir correcciones</button><button onClick={()=>decide('reject')}>Rechazar</button></div></fieldset>}
 {admin&&q.state!=='pending'&&reply&&<External href={reply}>Responder por WhatsApp</External>}
 {!admin&&q.state==='pending'&&<ShareRequest q={q}/>}
 {!admin&&q.state==='revise'&&<Link className="lg-btn primary" to="/panel/pedidos/nuevo" state={{revision:q}}>Corregir y volver a enviar</Link>}
 {!admin&&q.sale&&<Link className="lg-btn" to={'/panel/ventas/'+q.sale}>Ver seguimiento</Link>}
 </div></details>
}
export function Proposals({b,admin=false,selected}){
 const list=b.data?.proposals||[]
 if(!admin&&!list.length)return null
 const active=list.filter(q=>q.id===selected||['pending','revise'].includes(q.state)).sort((a,b)=>Number(b.id===selected)-Number(a.id===selected))
 const past=list.filter(q=>!active.includes(q))
 const row=q=><Proposal key={q.id} q={q} b={b} admin={admin} focus={selected===q.id}/>
 return <section className="lg lg-stack"><h2>Solicitudes de venta · {active.filter(q=>q.state==='pending').length} pendientes</h2>
 {selected&&!active.some(q=>q.id===selected)&&<p role="alert">Solicitud fuera de la bandeja o sin acceso.</p>}
 {active.map(row)}
 {past.length>0&&<details><summary>Resueltas en los últimos 30 días · {past.length}</summary>{past.map(row)}</details>}</section>
}
