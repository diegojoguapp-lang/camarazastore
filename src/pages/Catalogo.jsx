import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Bookmark, Search, SlidersHorizontal, X } from 'lucide-react'
import { ProductCard } from '../components/ProductCard'
import { getProducts } from '../lib/api'
import { catalogSorts, selectCatalogProducts } from '../lib/resellerCatalog'
import { useSavedProducts } from '../lib/useSavedProducts'
import { isSupabaseConfigured } from '../lib/supabase'
import '../styles/reseller-catalog.css'

export function Catalogo() {
  const [params, setParams] = useSearchParams()
  const search = params.get('q') || ''
  const category = params.get('categoria') || ''
  const stock = params.get('stock') || ''
  const order = params.get('orden') || 'priority'
  const savedOnly = params.get('guardados') === '1'
  const [filtersOpen, setFiltersOpen] = useState(Boolean(category || stock))
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const saved = useSavedProducts()

  useEffect(() => {
    let active = true
    setLoading(true)
    setFailed(false)
    getProducts().then(rows => { if (active) setProducts(rows) })
      .catch(() => { if (active) setFailed(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [attempt])

  function change(key, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  function clearFilters() {
    const next = new URLSearchParams(params)
    for (const key of ['q', 'categoria', 'stock', 'orden']) next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const categories = useMemo(() => [...new Set(products.map(product => product.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es')), [products])
  const filtered = useMemo(() => selectCatalogProducts(products, { search, category, stock, order, savedOnly, saved }),
    [products, search, category, stock, order, savedOnly, saved])
  const savedCount = products.filter(product => saved.has(product.id)).length
  const filteredBy = Boolean(search || category || stock || order !== 'priority')
  const filterCount = Number(Boolean(category)) + Number(Boolean(stock))

  return (
    <div className="cz-catalog"><div className="cz-inner">
      <Link className="cz-back" to="/"><ArrowLeft size={15} aria-hidden="true" /> Inicio</Link>
      <div className="cz-heading">
        <h1>Catálogo de reventa</h1>
        <div className="cz-views" aria-label="Selección del catálogo" role="group">
          <button type="button" aria-pressed={!savedOnly} onClick={() => change('guardados', '')}>Todos</button>
          <button type="button" aria-pressed={savedOnly} onClick={() => change('guardados', '1')}>
            <Bookmark size={16} aria-hidden="true" /> Guardados <span>{savedCount}</span>
          </button>
        </div>
      </div>
      <div className="cz-toolbar">
        <label className="cz-search"><Search size={19} aria-hidden="true" />
          <input aria-label="Buscar productos" type="search" placeholder="Buscar por producto, marca o modelo" value={search} onChange={e => change('q', e.target.value)} />
        </label>
        <button type="button" className="cz-filter-button" aria-expanded={filtersOpen} aria-controls="cz-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
          <SlidersHorizontal size={17} aria-hidden="true" /> Filtros{filterCount ? ' (' + filterCount + ')' : ''}
        </button>
        <label className="cz-order"><span>Ordenar</span>
          <select value={order} onChange={e => change('orden', e.target.value === 'priority' ? '' : e.target.value)}>
            {catalogSorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <div id="cz-filters" className="cz-filters" hidden={!filtersOpen}>
        <label>Categoría<select value={category} onChange={e => change('categoria', e.target.value)}>
          <option value="">Todas las categorías</option>{categories.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <label>Stock<select value={stock} onChange={e => change('stock', e.target.value)}>
          <option value="">Cualquier disponibilidad</option><option value="available">Con stock</option><option value="consult">Consultar stock</option><option value="sold_out">Sin stock</option>
        </select></label>
      </div>

      {loading ? <p role="status">Cargando productos…</p> : failed ? (
        <div className="cz-empty" role="alert"><p>No se pudo cargar el catálogo.</p><button type="button" className="cz-button" onClick={() => setAttempt(a => a + 1)}>Volver a intentar</button></div>
      ) : <>
        <div className="cz-count"><span aria-live="polite">{filtered.length} {filtered.length === 1 ? 'producto' : 'productos'}{savedOnly ? ' en tu selección' : ''}{!isSupabaseConfigured ? ' · Catálogo de muestra' : ''}</span>
          {filteredBy && <button type="button" onClick={clearFilters}><X size={14} aria-hidden="true" /> Limpiar filtros</button>}
        </div>
        {filtered.length ? <div className={'cz-products' + (filtered.length === 1 ? ' cz-products-single' : '')}>
          {filtered.map((product, index) => <ProductCard key={product.id} product={product} saved={saved.has(product.id)} priority={index === 0} />)}
        </div> : <div className="cz-empty">
          <h2>{savedOnly && !savedCount ? 'Todavía no guardaste productos' : 'No encontramos productos'}</h2>
          <p>{savedOnly && !savedCount ? 'Usá el marcador de cada producto para volver a consultarlo acá.' : filteredBy ? 'Probá con otra búsqueda o cambiá los filtros.' : 'Volvé a consultar el catálogo más adelante.'}</p>
          {savedOnly && !savedCount ? <button className="cz-button" type="button" onClick={() => change('guardados', '')}>Ver todos los productos</button> :
            filteredBy && <button className="cz-button" type="button" onClick={clearFilters}>Limpiar filtros</button>}
        </div>}
      </>}
    </div></div>
  )
}
