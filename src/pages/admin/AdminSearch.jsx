import { useEffect, useRef, useState } from 'react'
import { imageFallback } from '../../lib/utils'
import { useNavigate } from 'react-router-dom'
import { ArrowUpRight, CornerDownLeft, Search, X } from 'lucide-react'
import { adminGlobalSearch } from '../../lib/adminDashboardApi'

const fold = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function AdminSearch({ destinations, onClose }) {
  const dialog = useRef(null)
  const input = useRef(null)
  const [scope,changeScope]=useState('Todo')
  const [recent]=useState(()=>{
    try{
      const paths=JSON.parse(sessionStorage.getItem('cz.destinations')||'[]')
      return paths.map(path=>destinations.find(d=>d.path===path)).filter(Boolean)
    }catch{return []}
  })
  const [term, setTerm] = useState('')
  const [response, setResponse] = useState(null)
  const [selected, setSelected] = useState(0)
  const navigate = useNavigate()
  const query = term.trim()
  const matches = scope!=='Todo'?[]:query
    ? destinations.filter(row => fold(row.title + ' ' + row.group).includes(fold(query)))
    : destinations.slice(0,5)
  const current = response?.query === query ? response : null
  const records = current?.rows || []
  const labels = {producto:'Productos', cliente:'Clientes', venta:'Ventas', revendedor:'Revendedores', pago:'Pagos',proveedor:'Proveedores',compra:'Compras'}
  const groups = new Map()
  if(scope==='Todo'&&!query&&recent.length)groups.set('Recientes',recent)
  for (const record of records) {
    const name = labels[String(record.type).toLowerCase()] || 'Otros registros'
    if(scope!=='Todo' && scope!==name && !(scope==='Personas' && ['Clientes','Revendedores'].includes(name)))continue
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(record)
  }
  const entries = [...matches,...Array.from(groups.values()).flat()]
  const active = Math.min(selected,entries.length-1)

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    input.current.focus()
    return () => element.close()
  }, [])
  useEffect(() => {
    if (query.length < 2) return
    let live = true
    const timer = setTimeout(async () => {
      try {
        const found = await adminGlobalSearch(query)
        if (live) setResponse({query,rows:found.filter(row => row.path?.startsWith('/admin/')).map(row => ({
          photo:row.photo, id:row.result_id,
          type:row.result_type, path:row.path, title:row.title, group:row.subtitle || row.result_type, key:row.result_type + row.result_id
        }))})
      } catch {
        if (live) setResponse({query,error:true,rows:[]})
      }
    }, 230)
    return () => { live = false; clearTimeout(timer) }
  }, [query])
  useEffect(() => {
    if (active >= 0) dialog.current?.querySelector('#cz-search-option-' + active)?.scrollIntoView({block:'nearest'})
  }, [active,query,scope])

  function openResult(entry) {
    if (!entry) return
    if(destinations.some(d=>d.path===entry.path)){
      try{sessionStorage.setItem('cz.destinations',JSON.stringify([entry.path,...recent.map(r=>r.path).filter(p=>p!==entry.path)].slice(0,3)))}catch{/* optional */}
    }
    onClose()
    navigate(entry.path)
  }
  function keys(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && active >= 0) {
      event.preventDefault()
      openResult(entries[active])
    } else if (entries.length && ['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault()
      setSelected((active + (event.key === 'ArrowUp' ? -1 : 1) + entries.length) % entries.length)
    }
  }
  function option(row, index) {
    const Icon = row.Icon || ArrowUpRight
    const product = row.type==='producto' && row.id
    return <div className="ms-result" key={row.key || row.path}><button type="button" tabIndex={-1}
      role="option" id={'cz-search-option-' + index} aria-selected={active === index}
      onMouseDown={event => event.preventDefault()}
      onClick={() => openResult(row)}>
      {row.photo?<img src={row.photo} alt="" width="44" height="44" loading="lazy" onError={imageFallback}/>:<Icon size={17} />}<span><strong>{row.title}</strong><small>{row.group}</small></span>{!product&&<CornerDownLeft size={14} />}
    </button>{product&&<button type="button" className="ms-stock" aria-label={'Stock de '+row.title} onClick={()=>openResult({path:'/admin/inventario?movimiento='+encodeURIComponent(row.id)})}>Stock <ArrowUpRight size={14}/></button>}</div>
  }

  const scopes=['Todo','Productos','Compras','Personas','Ventas','Pagos','Proveedores']
  function setScope(value){changeScope(value);setSelected(0);input.current.focus()}
  return <dialog ref={dialog} className="cz-admin-search merch-search" aria-label="Buscar en el panel" onCancel={onClose}
    onKeyDown={event => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); onClose() } }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="cz-search-inner">
      <div className="cz-search-input">
        <Search size={22} />
        <input ref={input} role="combobox" aria-label="Buscar módulos y registros" aria-autocomplete="list" aria-expanded="true"
          aria-controls="cz-search-results" aria-activedescendant={active < 0 ? undefined : 'cz-search-option-' + active}
          value={term} autoComplete="off" placeholder="Buscar producto, código, pedido o persona…"
          onChange={event => { setTerm(event.target.value); setSelected(0); setResponse(null) }} onKeyDown={keys} />
        <button type="button" aria-label="Cerrar búsqueda" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="ms-scopes">{scopes.map(t=><button type="button" key={t} aria-pressed={scope===t} onClick={()=>setScope(t)}>{t}</button>)}
        <label>Buscar en<select value={scope} onChange={e=>setScope(e.target.value)}>{scopes.map(t=><option key={t}>{t}</option>)}</select></label>
      </div>
      <div className="cz-search-scroll">
        <div role="listbox" aria-label="Resultados de búsqueda" id="cz-search-results">
          {!!matches.length && <div role="group" aria-label={query ? 'Secciones' : 'Acciones rápidas'}>
            <h2 aria-hidden="true">{query ? 'Secciones' : 'Acciones rápidas'}</h2>{matches.map(option)}
          </div>}
          {Array.from(groups, ([name, rows]) => <div key={name} role="group" aria-label={name}>
            <h2 aria-hidden="true">{name}</h2>{rows.map((row,i) => option(row,entries.lastIndexOf(row) >= 0 ? entries.lastIndexOf(row) : i))}
          </div>)}
        </div>
        <div className="cz-search-status" role="status">
          {query.length >= 2 && !current ? 'Buscando registros…' : current?.error
            ? 'No se pudieron consultar los registros.' : query.length<2 && !entries.length?'Escribí al menos dos caracteres.':query && !entries.length ? 'Sin coincidencias.' : ''}
        </div>
      </div>
      <footer><span><kbd>↑</kbd> <kbd>↓</kbd> Seleccionar</span><span><kbd>Enter</kbd> Abrir</span><span><kbd>Esc</kbd> Cerrar</span></footer>
    </div>
  </dialog>
}
