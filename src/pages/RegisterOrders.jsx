import { useEffect, useState } from 'react'
import { ChevronRight, RefreshCw, Search, ShoppingBag, UserRound } from 'lucide-react'
import { filterPickups, registerRpc as rpc } from '../lib/register'
import { saleCode } from '../lib/businessOperations'
import { formatDateTimePy } from '../lib/dateUtils'
import { formatGs } from '../lib/utils'
import './registerOrders.css'

const customerTypes={RE:'Reventa', MA:'Mayorista', MI:'Cliente final'}

export function PickupQueue({session, input, disabled, choose}) {
  const [orders, setOrders]=useState(null)
  const [error, fail]=useState('')
  const [refresh, reload]=useState(0)
  const [loading, wait]=useState(true)
  const [query, search]=useState('')
  const [onlyResale, filter]=useState(false)
  const [matches, match]=useState(null)
  const term=query.trim()
  const phone=/^[+0-9() .-]+$/.test(term) && term.replace(/\D/g,'').length>=8

  // Refresh on return to Caja and while this list is visible. Never replace a selected order.
  useEffect(()=>{
    let active=true, running=false
    async function load() {
      if(running || document.hidden) return
      running=true
      try {
        const data=await rpc('pos_pickup_queue',{p_session:session})
        if(!Array.isArray(data)) throw Error('No se pudieron cargar los pedidos.')
        if(active){setOrders(data);fail('')}
      } catch(e) {
        if(active){fail(e.message || 'No se pudieron cargar los pedidos.');setOrders(null)}
      } finally {running=false;if(active)wait(false)}
    }
    load()
    const timer=setInterval(load,30000)
    document.addEventListener('visibilitychange',load)
    return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',load)}
  },[session,refresh])

  // Search a full phone number on the server without downloading a directory of numbers.
  useEffect(()=>{
    if(!phone || !orders) return
    let active=true
    const timer=setTimeout(async()=>{
      try {
        const rows=await rpc('pos_find_pickups',{p_session:session,p_term:term,p_mode:'phone'})
        if(active) match({term,numbers:new Set(rows.map(row=>String(row.number)))})
      } catch(e){if(active)match({term,error:e.message})}
    },250)
    return ()=>{active=false;clearTimeout(timer)}
  },[phone,term,session,orders])

  const result=phone && matches?.term===term ? matches : null
  const rows=filterPickups(orders||[],term,result?.numbers,onlyResale)
  const resaleCount=orders?.filter(row=>row.kind==='RE').length
  const canChoose=row=>row.action==='collect' && !disabled && !loading
  function submit(e) {
    e.preventDefault()
    if(!term || (phone && !result)) return
    const exact=rows.find(row=>String(row.number)===term.replace(/^ped-?/i,'').replace(/^0+/,''))
    const selected=exact || (rows.length===1 && rows[0])
    if(selected && canChoose(selected)) choose(selected.number)
  }
  return <div className="pickup-queue">
    <div className="pq-heading">
      <h3>Pedidos para retirar {orders && <span>{orders.length}</span>}</h3>
      <button type="button" disabled={disabled||loading} onClick={()=>{wait(true);reload(n=>n+1)}}>
        <RefreshCw size={15}/> Actualizar
      </button>
    </div>
    <form onSubmit={submit} className="pq-tools">
      <label><Search size={17}/>
        <input ref={input} type="search" value={query} disabled={disabled} maxLength={100}
          aria-label="Filtrar por cliente, revendedor, producto, pedido o celular"
          placeholder="Filtrar pedidos (opcional)" autoComplete="off"
          onChange={e=>{search(e.target.value);match(null)}}/>
      </label>
      <button type="button" aria-pressed={onlyResale} disabled={disabled}
        onClick={()=>filter(!onlyResale)}>Solo reventa {orders && '· '+resaleCount}</button>
    </form>
    {error ? <p role="alert">{error}</p> : !orders ? <p role="status">Cargando pedidos…</p> :
      !orders.length ? <div className="register-empty" role="status"><ShoppingBag size={28}/>
        <strong>No hay pedidos pendientes de retiro.</strong><span>Los pedidos para pasar a buscar van a aparecer acá.</span>
      </div> : !rows.length ? <p role="status">{phone&&!result?'Buscando por celular…':result?.error||'No hay coincidencias.'}
        {' '}<button type="button" onClick={()=>{search('');match(null);filter(false)}}>Ver todos</button></p> :
      <ul aria-label="Pedidos pendientes de retiro">
        {rows.map(row=>{
          const blocked=row.action!=='collect'
          const info=<>
            <span className="pq-who"><strong>{row.customer||'Sin nombre'}</strong>
              <small>{saleCode({sale_number:row.number})} · {formatDateTimePy(row.ordered)}</small>
              <span className={'pq-kind'+(row.kind==='RE'?' pq-reseller':'')}>{customerTypes[row.kind]}
                {row.kind==='RE'&&' · '+(row.reseller||row.seller_code||'Revendedor')}</span>
            </span>
            <span className="pq-product">{row.product}</span>
            <span className="pq-action"><b>{formatGs(row.amount)}</b>
              {blocked ? <small>{row.action==='prepaid'?'Pago anticipado · No cobrar':'Revisar cobro en Ventas'}</small> :
                <span>Ver pedido <ChevronRight size={16}/></span>}
            </span>
          </>
          return <li key={row.number}>{blocked ? <div className="pq-row">{info}</div> :
            <button type="button" className="pq-row" disabled={!canChoose(row)} onClick={()=>choose(row.number)}>{info}</button>}</li>
        })}
      </ul>}
  </div>
}

export function RegisterSeller({seller, select, disabled, customer, changeCustomer, toOrders, hasItems}) {
  const [query,search]=useState('')
  const [people,set]=useState([])
  const [hint,say]=useState('')
  const term=query.trim()
  useEffect(()=>{
    if(seller || term.length<2) return
    let active=true
    const timer=setTimeout(async()=>{
      try {
        const data=await rpc('web_resale_search',{p_kind:'seller',p_search:term})
        if(active){set(data);say(data.length?'':'No hay revendedores activos con ese dato.')}
      } catch(e){if(active)say(e.message)}
    },220)
    return ()=>{active=false;clearTimeout(timer)}
  },[term,seller])

  function reset(){search('');set([]);say('')}
  return <div className="register-seller">
    {!hasItems && <div className="rs-reminder">¿El cliente ya tiene un pedido?
      <button type="button" disabled={disabled} onClick={toOrders}>Ver pedidos para retirar</button>
    </div>}
    {seller ? <div className="rs-person"><UserRound size={20}/><span><small>Revendedor · {seller.code}</small>
      <strong>{seller.name}</strong></span><button type="button" disabled={disabled} onClick={()=>select(null)}>Cambiar</button>
    </div> : <div>
      <label>Revendedor
        <input autoComplete="off" value={query} maxLength={100} disabled={disabled} placeholder="Nombre, código o celular"
          onChange={e=>{reset();search(e.target.value);if(e.target.value.trim().length>=2)say('Buscando…')}}/>
      </label>
      {hint && <p role="status">{hint}</p>}
      {people.map(person=><button type="button" className="rs-match" key={person.id} disabled={disabled}
        onClick={()=>{select(person);reset()}}>{person.name} · {person.code}</button>)}
    </div>}
    <label>Nombre del cliente
      <input value={customer} maxLength={180} disabled={disabled} required autoComplete="off"
        placeholder="Quién retira y paga" onChange={e=>changeCustomer(e.target.value)}/>
    </label>
  </div>
}
