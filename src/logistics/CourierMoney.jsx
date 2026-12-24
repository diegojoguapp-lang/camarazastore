import {useState} from 'react'
import {businessDate,operationRange} from '../lib/operationDates'
import {byRoute,cashDue,clock,code,dayLabel,delivered,money,reconcile,total} from './model'
import {Feedback,Money,useBoard} from './ui'
import '../styles/order-flows.css'

function Choice({label,rows,choose,value,placeholder='Elegí una opción',required=false}){
 return <label>{label}<select value={value} required={required} onChange={e=>choose(e.target.value)}>
 <option value="">{placeholder}</option>{rows.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
}
function Line({label,children}){return <div className="cz-line"><span>{label}</span><strong>{children}</strong></div>}
export function RateEditor({b}){
 const [zone,Z]=useState(''),[driver,D]=useState(''),[amount,A]=useState('')
 const names=[...new Set(b.data.zones.map(z=>z.zone))].map(name=>({name,id:name}))
 return <details className="lg-box"><summary>Pago al repartidor por entrega · {b.data.rates.length} tarifas</summary>
 <p>Es independiente del envío cobrado al cliente. La excepción por repartidor tiene prioridad. Solo cambia las próximas entregas.</p>
 {b.data.rates.map(e=><Line key={e.zone+e.driver} label={e.zone+' · '+(b.data.drivers.find(d=>d.id===e.driver)?.name||'General')}>{money(e.amount)}</Line>)}
 <form className="lg-stack" onSubmit={async e=>{e.preventDefault();if(await b.act('rate',{zone,driver,amount},'Pago por entrega guardado'))A('')}}>
 <Choice label="Zona" value={zone} choose={Z} rows={names} required/>
 <Choice label="Repartidor" value={driver} choose={D} rows={b.data.drivers.filter(d=>d.active)} placeholder="General para toda la zona"/>
 <Money label="Pago por entrega (Gs.)" value={amount} onChange={A} required/>
 <button className="primary">Guardar pago por entrega</button></form></details>
}
function Pay({e,b}){
 const [amount,set]=useState(''),[note,N]=useState(''),[account,A]=useState(''),[category,C]=useState('')
 const data={id:e.id,previous:e.amount}
 return <details><summary>Definir, ajustar o registrar pago</summary>
 <form className="lg-stack" onSubmit={event=>{event.preventDefault();b.act('fix_pay',{...data,amount,note},'Importe actualizado')}}>
 <Money required value={amount} onChange={set} label="Nuevo importe (Gs.)"/>
 <label>Motivo<input value={note} required onChange={event=>N(event.target.value)} maxLength={300}/></label>
 <button>Guardar ajuste</button></form>
 {e.amount>0&&<form className="lg-stack lg-block" onSubmit={event=>{event.preventDefault();if(window.confirm('¿Ya pagaste '+money(e.amount)+' por '+code(e.number)+'? Se registrará un gasto separado.'))b.act('pay_driver',{...data,category,account},'Pago registrado como gasto')}}>
 <Choice label="Cuenta de pago" rows={b.data.accounts} value={account} choose={A} required/>
 <Choice label="Categoría del gasto" rows={b.data.categories} value={category} choose={C} required/>
 <button className="primary">Registrar pago de {money(e.amount)}</button></form>}</details>
}
function CashRoute({r,b,admin}){
 const jobs=byRoute(b.data.jobs,r),t=reconcile(r,jobs)
 const [value,set]=useState(''),[note,N]=useState('')
 const counted=r.closed?r.counted:r.declared
 return <section className="lg-stack lg-box"><h3>{dayLabel(businessDate(r.departure))} · {r.code} · {r.name}</h3>
 <small>{r.closed?'Cierre confirmado · '+dayLabel(businessDate(r.closed))+' '+clock(r.closed):r.submitted?'En revisión · '+clock(r.submitted):r.started?'Abierta':'Programada'}</small>
 <Line label="Fondo para vuelto">{money(r.funds)}</Line>
 {jobs.map(j=><div key={j.id}><Line label={code(j.number)+' · '+(j.returned?'Devuelto':j.failed?'Fallido':j.state==='delivered_pending'?'Entregado · Saldo en el local':delivered(j)?'Entregado':'Sin cobrar')}>{money(j.state==='delivered_paid'?cashDue(j):0)} en efectivo</Line>
 {j.adminCollected>0&&<small>Cobrado en el local · {money(j.adminCollected)}</small>}
 {j.transfer>0&&<small>Transferencia {j.credited?'acreditada':'pendiente'} · {money(j.transfer)}</small>}
 {j.state==='delivered_paid'&&cashDue(j)>0&&j.tender>cashDue(j)&&<small>Recibido {money(j.tender)} · Vuelto {money(j.tender-cashDue(j))}</small>}</div>)}
 <Line label="Efectivo neto cobrado">{money(t.cash)}</Line>
 <Line label="Transferencias acreditadas">{money(t.bank)}</Line>
 <Line label="Transferencias pendientes">{money(total(jobs.filter(j=>!j.credited),j=>j.transfer))}</Line>
 <Line label="Gastos de ruta">− {money(r.budget)}</Line>
 <Line label="Paquetes devueltos">{r.returned_count||0} de {(r.returned_count||0)+jobs.filter(j=>j.failed).length}</Line>
 {r.returns?.map(x=><small key={x.number+'-'+x.at}>{code(x.number)} · Devuelto el {dayLabel(businessDate(x.at))} {clock(x.at)}</small>)}
 <Line label="Efectivo esperado">{money(t.expected)}</Line>
 {counted!=null&&<><Line label="Contado">{money(counted)}</Line><Line label="Diferencia">{money(counted-t.expected)}</Line></>}
 {r.difference_note&&<p>{r.difference_note}</p>}
 <div className="lg-soft"><Line label="Pendiente de entregar">{money(r.closed?0:t.expected)}</Line></div>
 {!admin&&r.started&&!r.closed&&<form className="lg-stack" onSubmit={async event=>{event.preventDefault();if(await b.act('submit_cash',{route:r.id,updated:r.updated,amount:value,note},'Presentada para revisión del local')){set('');N('')}}}>
 <Money label="Efectivo contado (Gs.)" required value={value} onChange={set}/>
 {value!==''&&Number(value)!==t.expected&&<label>Diferencia {money(value-t.expected)} · Contanos qué pasó<textarea required value={note} onChange={ev=>N(ev.target.value)} maxLength={300}/></label>}
 <button disabled={jobs.some(j=>!delivered(j)&&!j.failed)} className="primary">Presentar rendición</button></form>}
 </section>
}
export function CourierMoney({admin=false,cash=false}){
 const [period,set]=useState(()=>operationRange('today')),[driver,D]=useState(''),[route,R]=useState('')
 const b=useBoard(period.from,period.to)
 const routes=(b.data?.routes||[]).filter(r=>!driver||r.driver===driver)
 const selected=routes.filter(r=>!route||r.id===route)
 const list=(b.data?.earnings||[]).filter(e=>(!driver||driver===e.driver)&&(!route||route===e.route))
 const amount=total(list,e=>e.amount),paid=total(list.filter(e=>e.paid),e=>e.amount)
 const days=[...new Set(list.map(e=>businessDate(e.earned)))]
 return <section className="lg-stack">
 <h2>{admin?'Ganancias y rendiciones':cash?'Rendición':'Mis ganancias'}</h2>
 <div className="lg-tabs">{[['today','Hoy'],['this_week','Esta semana'],['last_week','Semana anterior']].map(([v,label])=><button key={v} aria-pressed={period.from===operationRange(v).from&&period.to===operationRange(v).to} onClick={()=>{R('');set(operationRange(v))}}>{label}</button>)}</div>
 <div className="lg-two">{['from','to'].map(k=><label key={k}>{k==='from'?'Desde':'Hasta'}<input type="date" value={period[k]} onChange={e=>{if(e.target.value){R('');set({...period,[k]:e.target.value})}}}/></label>)}</div>
 <Feedback b={b}/>
 {b.data&&<fieldset disabled={b.busy} className="lg-stack">
 <div className="lg-two">{admin&&<Choice label="Repartidor" rows={b.data.drivers} value={driver} choose={v=>{D(v);R('')}} placeholder="Todos"/>}
 <Choice label="Ruta" rows={routes.map(r=>({id:r.id,name:r.code+' · '+r.name}))} value={route} choose={R} placeholder="Todas"/></div>
 {!cash&&<><div className="lg-box"><Line label="Ganado con tarifa definida">{money(amount)}</Line><Line label="Pagado">{money(paid)}</Line><Line label="Pendiente de pago">{money(amount-paid)}</Line>
 <Line label="Pago por definir">{list.filter(e=>e.amount==null).length}</Line>
 <small>El pago al repartidor se liquida aparte. No se descuenta de la rendición.</small></div>
 {days.map(d=><div className="lg-box lg-stack" key={d}><h3>{dayLabel(d)} · {money(total(list.filter(e=>businessDate(e.earned)===d),e=>e.amount))}</h3>
 {list.filter(e=>businessDate(e.earned)===d).map(e=>{const r=routes.find(r=>r.id===e.route);return <div className="lg-block" key={e.id}>
 <strong>{code(e.number)} · {r?.code} · {r?.name}</strong>
 <small>Entrega {clock(e.earned)} · Envío al cliente {money(e.fee)} · Zona {e.zone||'sin definir'}</small>
 <Line label={e.paid?'Pagado el '+dayLabel(businessDate(e.paid)):'Por pagar'}>{e.amount==null?'Pago por definir':money(e.amount)}</Line>
 {e.note&&<p>Ajuste · {e.note}</p>}{admin&&!e.paid&&<Pay key={e.amount} e={e} b={b}/>}</div>})}</div>)}
 {selected.flatMap(r=>r.returns?.map(x=><small key={x.number+'-'+x.at}>{r.code} · {code(x.number)} · Devuelto · Revisar incidencia</small>)||[])}
 {selected.map(r=>byRoute(b.data.jobs,r).filter(j=>j.failed).map(j=><small key={j.id}>{r.code} · {code(j.number)} · {j.returned?'Devuelto':'Fallido'} · Revisar incidencia</small>))}
 {!list.length&&<p>Sin entregas cobradas en este período.</p>}</>}
 {(cash||admin)&&(!selected.length?<p>Sin rutas para estas fechas.</p>:selected.map(r=><CashRoute key={r.id} r={r} b={b} admin={admin}/>))}
 {admin&&<h2>Validar y cerrar recorridos</h2>}
 </fieldset>}
 </section>
}
