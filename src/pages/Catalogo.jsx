import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Bookmark, Info, Search, SlidersHorizontal, X } from 'lucide-react'
import { ProductCard } from '../components/ProductCard'
import { getProducts } from '../lib/api'
import { catalogSorts, selectCatalogProducts } from '../lib/resellerCatalog'
import { useSavedProducts } from '../lib/useSavedProducts'
import { isSupabaseConfigured } from '../lib/supabase'
import '../styles/reseller-catalog.css'
import '../styles/reseller-shop.css'
import '../styles/order-flows.css'

export function Catalogo({reseller=false}) {
  const [params, setParams] = useSearchParams()
  const search = params.get('q') || ''
  const category = params.get('categoria') || ''
  const stock = params.get('stock') || ''
  const order = catalogSorts.find(([key]) => key === params.get('orden'))?.[0] || 'priority'
  const savedOnly = params.get('guardados') === '1'
  const [filtersOpen, setFiltersOpen] = useState(Boolean(category || stock || order !== 'priority'))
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

  useEffect(() => {
    if (loading || failed) return
    const key = 'catalogScroll:' + window.location.pathname + window.location.search
    try {
      const position = sessionStorage.getItem(key)
      if (position) {
        window.scrollTo(0, Number(position))
        sessionStorage.removeItem(key)
      }
    } catch { /* navegación privada */ }
  }, [loading,failed])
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
    <div className="cz-catalog cz-resale"><div className="cz-inner">
      <div className="cz-detail-bar">
        <Link className="cz-back rs-brand" to="/"><ArrowLeft size={18} aria-hidden="true" /> Camaraza.</Link>
        <button type="button" className="cz-saved-view" onClick={() => change('guardados', savedOnly ? '' : '1')}>
          <Bookmark size={18} fill={savedOnly ? 'currentColor' : 'none'} aria-hidden="true" />
          {savedOnly ? 'Ver todos' : 'Guardados' + (savedCount ? ' (' + savedCount + ')' : '')}
        </button>
      </div>
      <div className="cz-heading"><h1>{savedOnly ? 'Productos guardados' : 'Catálogo de reventa'}</h1>{reseller && <Link to="/panel/pedidos/nuevo" className="cz-start">+ Cargar venta</Link>}</div>
      <label className="cz-search-title" htmlFor="cz-catalog-search">Buscar un producto</label>
      <div className="cz-toolbar" role="search" aria-label="Catálogo">
        <div className="cz-search"><Search size={19} aria-hidden="true" />
          <input id="cz-catalog-search" type="search" placeholder="Buscar productos" value={search} onChange={e => change('q', e.target.value)} />
        </div>
        <button type="button" className="cz-filter-button" aria-expanded={filtersOpen} aria-controls="cz-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
          <SlidersHorizontal size={17} aria-hidden="true" /> Filtros{filterCount ? ' (' + filterCount + ')' : ''}
        </button>
      </div>
      <div id="cz-filters" className="cz-filters" hidden={!filtersOpen}>
        <label>Categoría<select value={category} onChange={e => change('categoria', e.target.value)}>
          <option value="">Todas las categorías</option>{categories.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <label>Disponibilidad<select value={stock} onChange={e => change('stock', e.target.value)}>
          <option value="">Todas</option><option value="available">Disponibles</option><option value="consult">Consultar disponibilidad</option><option value="sold_out">Agotados</option>
        </select></label>
        <label className="cz-order">Ordenar por<select value={order} onChange={e => change('orden', e.target.value === 'priority' ? '' : e.target.value)}>
          {catalogSorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      </div>

      {loading ? <p role="status">Cargando productos…</p> : failed ? (
        <div className="cz-empty" role="alert"><p>No se pudo cargar el catálogo.</p><button type="button" className="cz-button" onClick={() => setAttempt(a => a + 1)}>Volver a intentar</button></div>
      ) : <>
        <div className="cz-count">
          {filtered.length > 0 && <p className="cz-price-tip"><Info size={17} aria-hidden="true" /><span>Al <strong>precio base</strong> sumale tu ganancia.</span></p>}
          <span aria-live="polite">{filtered.length} {filtered.length === 1 ? 'producto' : 'productos'}{savedOnly ? ' en tu selección' : ''}{!isSupabaseConfigured ? ' · Catálogo de muestra' : ''}</span>
          {filteredBy && <button type="button" onClick={clearFilters}><X size={14} aria-hidden="true" /> Limpiar filtros</button>}
        </div>
        {filtered.length ? <div className="cz-products">
          {filtered.map((product, index) => <ProductCard key={product.id} product={product} saved={saved.has(product.id)} priority={index === 0} />)}
        </div> : <div className="cz-empty">
          <h2>{savedOnly && !savedCount ? 'Todavía no guardaste productos' : 'No encontramos productos'}</h2>
          <p>{savedOnly && !savedCount ? 'Tocá el marcador de la foto para guardar un producto acá.' : filteredBy ? 'Probá con otro nombre o limpiá los filtros para ver más productos.' : 'Volvé a consultar el catálogo más adelante.'}</p>
          {savedOnly && !savedCount ? <button className="cz-button" type="button" onClick={() => change('guardados', '')}>Ver todos los productos</button> :
            filteredBy && <button className="cz-button" type="button" onClick={clearFilters}>Limpiar filtros</button>}
        </div>}
      </>}
    </div></div>
  )
}
