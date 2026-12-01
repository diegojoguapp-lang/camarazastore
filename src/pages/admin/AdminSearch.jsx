import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUpRight, CornerDownLeft, Search, X } from 'lucide-react'
import { adminGlobalSearch } from '../../lib/adminDashboardApi'

const fold = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function AdminSearch({ destinations, onClose }) {
  const dialog = useRef(null)
  const input = useRef(null)
  const [term, setTerm] = useState('')
  const [response, setResponse] = useState(null)
  const [selected, setSelected] = useState(0)
  const navigate = useNavigate()
  const query = term.trim()
  const matches = query
    ? destinations.filter(row => fold(row.title + ' ' + row.group).includes(fold(query)))
    : destinations.slice(0,3)
  const current = response?.query === query ? response : null
  const records = current?.rows || []
  const labels = {producto:'Productos', cliente:'Clientes', venta:'Ventas', revendedor:'Revendedores', pago:'Pagos'}
  const groups = new Map()
  for (const record of records) {
    const name = labels[String(record.type).toLowerCase()] || 'Otros registros'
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
        if (live) setResponse({query,rows:found.filter(row => row.path?.startsWith('/admin/')).slice(0,12).map(row => ({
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
  }, [active])

  function openResult(entry) {
    if (!entry) return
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
    return <button key={row.key || row.path} type="button" tabIndex={-1}
      role="option" id={'cz-search-option-' + index} aria-selected={active === index}
      onMouseDown={event => event.preventDefault()}
      onClick={() => openResult(row)}>
      <Icon size={17} /><span><strong>{row.title}</strong><small>{row.group}</small></span><CornerDownLeft size={14} />
    </button>
  }

  return <dialog ref={dialog} className="cz-admin-search" aria-label="Buscar en el panel" onCancel={onClose}
    onKeyDown={event => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); onClose() } }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="cz-search-inner">
      <div className="cz-search-input">
        <Search size={22} />
        <input ref={input} role="combobox" aria-label="Buscar módulos y registros" aria-autocomplete="list" aria-expanded="true"
          aria-controls="cz-search-results" aria-activedescendant={active < 0 ? undefined : 'cz-search-option-' + active}
          value={term} autoComplete="off" placeholder="Sección, cliente, código o ticket…"
          onChange={event => { setTerm(event.target.value); setSelected(0); setResponse(null) }} onKeyDown={keys} />
        <button type="button" aria-label="Cerrar búsqueda" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="cz-search-scroll">
        <div role="listbox" aria-label="Resultados de búsqueda" id="cz-search-results">
          {!!matches.length && <div role="group" aria-label={query ? 'Secciones' : 'Acciones rápidas'}>
            <h2 aria-hidden="true">{query ? 'Secciones' : 'Acciones rápidas'}</h2>{matches.map(option)}
          </div>}
          {Array.from(groups, ([name, rows]) => <div key={name} role="group" aria-label={name}>
            <h2 aria-hidden="true">{name}</h2>{rows.map(row => option(row,entries.indexOf(row)))}
          </div>)}
        </div>
        <div className="cz-search-status" role="status">
          {query.length >= 2 && !current ? 'Buscando registros…' : current?.error
            ? 'No se pudieron consultar los registros.' : query && !entries.length ? 'Sin coincidencias.' : ''}
        </div>
      </div>
      <footer><span><kbd>↑</kbd> <kbd>↓</kbd> Seleccionar</span><span><kbd>Enter</kbd> Abrir</span><span><kbd>Esc</kbd> Cerrar</span></footer>
    </div>
  </dialog>
}
