import { useContext } from 'react'
import { ShopContext } from '../collection'
import { findProducts, giftMatch } from '../../lib/catalogSearch'
import { formatGs } from '../../lib/utils'
import { SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams, useParams } from 'react-router-dom'
import { getRetailCategories, getRetailProducts } from '../../lib/storefrontApi'
import { canAdd, ProductCard } from '../components/ProductCard'
import { StoreFooter, StoreSearch, StoreSkeleton } from '../components/StoreChrome'
import { getPublicCategoryUrl, STORE_ORIGIN } from '../config'
import { useStoreSeo } from '../seo'
import { catalogSeo, categoryLabel, unavailableSeo } from '../metadata'

const defaultFilters = { minPrice: '', maxPrice: '', availableOnly: false, order: 'relevant' }

export function CategoryPage({ onAdd, allProducts = false }) {
  const { slug } = useParams()
  const [params] = useSearchParams()
  const {favorites,recent}=useContext(ShopContext)
  const view=params.get('vista'), group=params.get('regalo')
  const gift=!!group
  const [who,choose]=useState(group||'todos')
  const [query, setQuery] = useState(params.get('buscar') || '')
  const [debouncedQuery, setDebouncedQuery] = useState(query)
  const [filters, setFilters] = useState({...defaultFilters,availableOnly:gift,maxPrice:group==='todos'?150000:''})
  const [draft, setDraft] = useState(defaultFilters)
  const [filterOpen, setFilterOpen] = useState(false)
  const [raw, setProducts] = useState([])
  const [categoryRows, setCategories] = useState(null)
  const categories = useMemo(() => categoryRows || [], [categoryRows])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const category = categories.find((item) => item.slug === slug)
  const isAll = allProducts || slug === 'todos'
  const title = gift?'Ideas para regalar':view==='favoritos'?'Favoritos':view==='recientes'?'Vistos recientemente':isAll ? 'Todos los productos' : categoryLabel(category?.name) || 'Productos'
  const canonical = isAll ? `${STORE_ORIGIN}/productos` : getPublicCategoryUrl(slug)
  const seo = isAll || category ? catalogSeo(category) : categoryRows ? unavailableSeo('Categoría no disponible', canonical) : null
  if (seo && (['vista', 'buscar', 'regalo'].some(key => params.has(key)) || Number(category?.product_count) === 0)) {
    seo.noindex = true
    seo.graph = null
  }
  useStoreSeo(seo, canonical)

  useEffect(() => {
    getRetailCategories().then(setCategories).catch(() => setCategories(null))
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 350)
    return () => clearTimeout(timer)
  }, [query])
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    getRetailProducts({ ...filters, categorySlug: filters.categorySlug || (isAll ? null : slug), search: null })
      .then((rows) => active && setProducts(rows)).catch((reason) => active && setError(reason.message)).finally(() => active && setLoading(false))
    return () => { active = false }
  }, [filters, isAll, slug])

  const products=useMemo(()=>{
    let rows=findProducts(raw,debouncedQuery,filters.order)
    if(filters.order==='relevant'&&view!=='recientes')rows=[...rows].sort((a,b)=>Number(canAdd(b))-Number(canAdd(a)))
    if(gift)return rows.filter(p=>giftMatch(p,who))
    if(view==='favoritos')return rows.filter(p=>favorites.includes(p.id))
    if(view==='recientes'){
      const seen=rows.filter(p=>recent.includes(p.id))
      return filters.order==='relevant'?seen.sort((a,b)=>recent.indexOf(a.id)-recent.indexOf(b.id)):seen
    }
    return rows
  },[raw,debouncedQuery,filters.order,gift,who,view,favorites,recent])
  const children = useMemo(() => categories.filter((item) => item.parent_id === category?.id && Number(item.product_count) > 0), [categories, category])
  return <>
    <main className="sf-main sf-category-page">
      <StoreSearch value={query} onChange={setQuery} onClear={() => setDebouncedQuery('')} onSubmit={(event) => event.preventDefault()} loading={loading && Boolean(debouncedQuery)} />
      <div className="sf-category-title"><div><h1>{title}</h1><p>{loading ? 'Buscando productos...' : `${products.length} producto${products.length === 1 ? '' : 's'}`}</p></div><button type="button" onClick={() => { setDraft(filters); setFilterOpen(true) }}><SlidersHorizontal size={18} /> Filtros</button></div>
      <Link className="sf-return" to="/">← Volver al inicio</Link>
      {gift&&<div className="sf-gift-options">{[['todos','Todos'],['peques','Para niños'],['ella','Para ella'],['el','Para él']].map(([k,label])=><button key={k} aria-pressed={who===k} onClick={()=>choose(k)}>{label}</button>)}</div>}
      {(gift||debouncedQuery||filters.maxPrice)&&<div className="sf-limit"><select aria-label="Presupuesto máximo" value={filters.maxPrice} onChange={e=>setFilters({...filters,maxPrice:e.target.value})}>
        <option value="">Cualquier precio</option>{[...new Set([50000,100000,150000,200000,250000,Number(filters.maxPrice)].filter(Boolean))].map(n=><option key={n} value={n}>Hasta {formatGs(n)}</option>)}</select>
        {!!filters.maxPrice&&<button onClick={()=>setFilters({...filters,maxPrice:''})}>Quitar límite</button>}</div>}
      {!!children.length && <nav className="sf-subcategories">{children.map((item) => <Link key={item.id} to={`/categoria/${item.slug}`}>{item.name}</Link>)}</nav>}
      {error && <div className="sf-notice is-error">{error}</div>}
      {loading ? <StoreSkeleton cards={8} /> : products.length ? <div className="sf-grid">{products.map((product) => <ProductCard key={product.id} product={product} onAdd={onAdd} />)}</div> : <div className="sf-empty"><strong>{view==='favoritos'&&!favorites.length?'Todavía no tenés favoritos':'No hay resultados'}</strong><p>{view==='favoritos'&&!favorites.length?'Tocá el corazón de un producto para guardarlo.':'Probá cambiando los filtros o la búsqueda.'}</p></div>}
    </main>
    <StoreFooter />
    {filterOpen && <div className="sf-filter-layer" role="dialog" aria-modal="true" aria-label="Filtros de productos"><button className="sf-filter-backdrop" type="button" onClick={() => setFilterOpen(false)} aria-label="Cerrar filtros" /><form className="sf-filter-panel" onSubmit={(event) => { event.preventDefault(); setFilters(draft); setFilterOpen(false) }}>
      <header><h2>Filtrar productos</h2><button type="button" onClick={() => setFilterOpen(false)} aria-label="Cerrar"><X size={21} /></button></header>
      <label>Categoría<select value={draft.categorySlug || ''} onChange={(event) => setDraft((value) => ({ ...value, categorySlug: event.target.value }))}><option value="">{isAll ? 'Todas' : title}</option>{categories.filter((item) => item.is_active !== false && item.slug !== slug && Number(item.product_count) > 0).map((item) => <option key={item.id || item.slug} value={item.slug}>{item.parent_name ? item.parent_name + ' / ' : ''}{item.name}</option>)}</select></label>
      <label>Ordenar por<select value={draft.order} onChange={(event) => setDraft((value) => ({ ...value, order: event.target.value }))}><option value="relevant">Relevantes</option><option value="newest">Más nuevos</option><option value="price_asc">Menor precio</option><option value="price_desc">Mayor precio</option></select></label>
      <fieldset><legend>Rango de precio</legend><div><label>Desde<input type="number" min="0" inputMode="numeric" value={draft.minPrice} onChange={(event) => setDraft((value) => ({ ...value, minPrice: event.target.value }))} /></label><label>Hasta<input type="number" min="0" inputMode="numeric" value={draft.maxPrice} onChange={(event) => setDraft((value) => ({ ...value, maxPrice: event.target.value }))} /></label></div></fieldset>
      <label className="sf-check"><input type="checkbox" checked={draft.availableOnly} onChange={(event) => setDraft((value) => ({ ...value, availableOnly: event.target.checked }))} /> Solo productos disponibles</label>
      <footer><button className="sf-secondary-button" type="button" onClick={() => { setDraft(defaultFilters); setFilters(defaultFilters); setFilterOpen(false) }}>Limpiar</button><button className="sf-primary-button" type="submit">Aplicar</button></footer>
    </form></div>}
  </>
}
