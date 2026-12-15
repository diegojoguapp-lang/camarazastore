import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Plus, Search, Trash2 } from 'lucide-react'
import { GuaraniInput } from '../components/GuaraniInput'
import { supabase } from '../lib/supabase'
import { formatGs } from '../lib/utils'

function SearchField({kind, onSelect}) {
  const seller = kind === 'seller'
  const [term, setTerm] = useState('')
  const [results, setResults] = useState([])
  const [message, setMessage] = useState('')
  const input = useRef(null)
  const submitSearch = useRef(false)
  const query = term.trim()

  const choose = useCallback(row => {
    if (input.current?.matches(':disabled')) return
    onSelect(row)
    setTerm('')
    setResults([])
    setMessage('')
    input.current?.focus()
  },[onSelect])

  useEffect(() => {
    if (query.length < 2) return
    let live = true
    const timer = setTimeout(async () => {
      try {
        const {data,error} = await supabase.rpc('web_resale_search',{p_kind:kind,p_search:query})
        if (!live) return
        if (error) throw error
        // A scanner sends Enter before the debounced lookup finishes.
        if (submitSearch.current && data.length===1) {
          submitSearch.current=false
          choose(data[0])
          return
        }
        setResults(data)
        setMessage(data.length ? '' : seller ? 'No encontramos un revendedor activo.' : 'Sin productos disponibles para reventa.')
      } catch {
        if (live) setMessage('No se pudo buscar. Volvé a intentarlo.')
      }
    },200)
    return () => {live=false; clearTimeout(timer)}
  },[kind,query,seller,choose])

  return <div className="resale-lookup">
    <label>{seller?'Revendedor':'Agregar producto'}
      <span><Search size={17} aria-hidden="true"/>
        <input type="search" ref={input} autoComplete="off" value={term} maxLength={100}
          placeholder={seller?'Nombre, código o celular':'Nombre, modelo o código'}
          onChange={e=>{
            submitSearch.current=false
            if (e.target.value.trim() !== query) {
              setResults([])
              setMessage(e.target.value.trim().length>=2?'Buscando…':'')
            }
            setTerm(e.target.value)
          }}
          onKeyDown={e=>{
            if (e.key!=='Enter') return
            e.preventDefault()
            if (results.length===1) choose(results[0])
            else if (!seller && !results.length) submitSearch.current=true
          }}/>
      </span>
    </label>
    {message && <small role="status">{message}</small>}
    {results.length>0 && <div className="resale-results">
      {results.map(row=><button type="button" key={row.id} onClick={()=>choose(row)}>
        {row.main_image_url && <img src={row.main_image_url} alt=""/>}
        <span><strong>{row.name}</strong>
          <small>{seller ? row.code : [row.sku,'Base '+formatGs(row.base),row.available!=null && row.available+' disp.'].filter(Boolean).join(' · ')}</small>
        </span>
        {seller?'Elegir':<Plus size={19}/>}
      </button>)}
    </div>}
  </div>
}

export function SellerField({seller,onChange}) {
  if (!seller) return <SearchField kind="seller" onSelect={onChange}/>
  return <div className="resale-seller">
    <Check size={19}/>
    <span><small>Revendedor · {seller.code}</small><strong>{seller.name}</strong></span>
    <button type="button" onClick={()=>onChange(null)}>Cambiar</button>
  </div>
}

function problem(line) {
  if (!Number.isInteger(line.qty) || line.qty<1 || line.qty>9999) return 'Revisá la cantidad.'
  if (line.available!=null && line.qty>line.available) return 'Solo hay '+line.available+' disponibles.'
  if (Number(line.price)<line.base) return 'El precio debe ser igual o superior a la base.'
  if (line.qty*line.price>999999999999) return 'Revisá el importe.'
  return ''
}

export function resaleTotals(lines) {
  const commission=lines.reduce((sum,line)=>sum+(line.price-line.base)*line.qty,0)
  return {commission,invalid:lines.some(line=>Boolean(problem(line)))}
}

export function ResaleProducts({lines,setLines}) {
  function update(id,values) {
    setLines(old=>old.map(item=>item.id===id?{...item,...values}:item))
  }
  const add = useCallback(product => {
    setLines(old=>old.some(item=>item.id===product.id)
      ? old.map(item=>item.id===product.id ? {...item,qty:Number(item.qty)+1} : item)
      : [...old,{...product,qty:1}])
  },[setLines])

  return <>
    <SearchField kind="product" onSelect={add}/>
    {lines.map(line=><div key={line.id} className="resale-line">
      <div className="resale-title">
        {line.main_image_url && <img src={line.main_image_url} alt=""/>}
        <span><strong>{line.name}</strong><small>Base {formatGs(line.base)} por unidad</small></span>
        <button type="button" aria-label={'Quitar '+line.name} onClick={()=>setLines(old=>old.filter(i=>i.id!==line.id))}><Trash2 size={17}/></button>
      </div>
      <div className="resale-values">
        <label>Cantidad<input type="number" min="1" max="9999" required value={line.qty}
          onChange={e=>update(line.id,{qty:e.target.value===''?'':Number(e.target.value)})}/></label>
        <label>Precio unitario (Gs.)<GuaraniInput required value={line.price} onAmount={value=>update(line.id,{price:value===''?'':Number(value)})}/></label>
        <span><small>Subtotal</small><strong>{formatGs(line.qty*line.price)}</strong></span>
      </div>
      {problem(line) && <p role="alert">{problem(line)}</p>}
    </div>)}
  </>
}
