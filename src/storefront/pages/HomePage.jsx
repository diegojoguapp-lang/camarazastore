import { useContext, Fragment } from 'react'
import { Gift, ChevronRight } from 'lucide-react'
import { ShopContext } from '../collection'
import { findProducts } from '../../lib/catalogSearch'
import { ArrowRight, MessageCircle, ShieldCheck, Truck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getRetailHome, getRetailProducts } from '../../lib/storefrontApi'
import { getDisplayImageUrl, imageFallback } from '../../lib/utils'
import { CategoryRail, StoreFooter, StoreSearch, StoreSkeleton } from '../components/StoreChrome'
import { canAdd, ProductCard, ProductRail } from '../components/ProductCard'
import { STORE_COPY, STORE_PROFILES, STORE_IDENTITY } from '../config'
import { homeSeo } from '../metadata'
import { useStoreSeo } from '../seo'

function CampaignBanner({ banner }) {
  if (!banner) return null
  const hasTitle=/[\p{L}\p{N}]/u.test(banner.title || '')
  const content = <>
    <picture>
      {banner.desktop_image_url && <source media="(min-width: 768px)" srcSet={banner.desktop_image_url} />}
      <img src={banner.mobile_image_url} alt={hasTitle ? '' : 'Destacados de Camaraza Store'} width="1200" height="800" fetchPriority="high" decoding="async" onError={imageFallback} />
    </picture>
    <div>
      {hasTitle && <h2>{banner.title}</h2>}
      {banner.subtitle && <p>{banner.subtitle}</p>}
      {banner.button_text && <span>{banner.button_text} <ArrowRight size={18} /></span>}
    </div>
  </>
  if (!banner.target_url) return <div className="sf-campaign-banner">{content}</div>
  if (banner.target_url.startsWith('/')) return <Link className="sf-campaign-banner" to={banner.target_url}>{content}</Link>
  return <a className="sf-campaign-banner" href={banner.target_url} target="_blank" rel="noreferrer">{content}</a>
}

export function HomePage({ onAdd }) {
  const navigate = useNavigate()
  const {recent} = useContext(ShopContext)
  const [catalog,setCatalog]=useState(null)
  const [searchFailed,setSearchFailed]=useState(false)
  const [home, setHome] = useState(null)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useStoreSeo(homeSeo)

  useEffect(() => {
    let active = true
    getRetailHome().then((data) => active && setHome(data)).catch((reason) => active && setError(reason.message)).finally(() => active && setLoading(false))
    return () => { active = false }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim().toLowerCase()), 280)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(()=>{
    if(!debounced||catalog)return
    let live=true
    setSearchFailed(false)
    getRetailProducts().then(rows=>{if(live)setCatalog(rows)}).catch(()=>{if(live)setSearchFailed(true)})
    return ()=>{live=false}
  },[debounced,catalog])
  const results=useMemo(()=>debounced?findProducts(catalog||[],debounced).sort((a,b)=>Number(canAdd(b))-Number(canAdd(a))).slice(0,12):[],[catalog,debounced])
  const groups=useMemo(()=>{
    if(!home)return []
    const seen=new Set()
    return [home.featured,...home.sections.map(s=>s.products)].map(items=>{
      const visible=[]
      for(const product of [...items].sort((a,b)=>Number(canAdd(b))-Number(canAdd(a)))){
        if(seen.has(product.id))continue
        visible.push(product)
        seen.add(product.id)
        if(visible.length===5)break
      }
      return visible
    })
  },[home])
  const heroProduct = home?.featured?.[0] || home?.sections?.[0]?.products?.[0]
  const banner = home?.banner
  const poster = banner && (!banner.desktop_image_url || !/[\p{L}\p{N}]/u.test(banner.title || ''))

  return <>
    <main className="sf-main">
      <StoreSearch value={query} onChange={setQuery} onClear={() => setDebounced('')} onSubmit={(event) => { event.preventDefault(); if (query.trim()) navigate(`/productos?buscar=${encodeURIComponent(query.trim())}`) }} />
      {debounced ? <section className="sf-search-results">
        <div className="sf-section-heading"><h2>Resultados</h2><Link to={`/productos?buscar=${encodeURIComponent(query.trim())}`}>Ver todos <span>›</span></Link></div>
        {!catalog&&!searchFailed&&<StoreSkeleton />}{searchFailed&&<div className="sf-notice">No se pudo completar la búsqueda. Volvé a intentar.</div>}
        {catalog && !results.length && <div className="sf-empty"><strong>No encontramos productos</strong><p>Probá con otro nombre, marca o categoría.</p></div>}
        <div className="sf-grid">{results.map((product) => <ProductCard key={product.id} product={product} onAdd={onAdd} />)}</div>
      </section> : <>
        {!loading&&(banner ? (poster?<div className="sf-poster"><CampaignBanner banner={banner}/><GiftLinks/></div>:<CampaignBanner banner={banner}/>) : <section className="sf-hero">
          <div><span>Tu tienda en Paraguay</span><h2>Tecnología, juguetes y hogar</h2><p>Compará precios en guaraníes y coordiná tu pedido por WhatsApp.</p><Link to="/productos">Ver productos <ArrowRight size={18} /></Link></div>
          {heroProduct && <img src={getDisplayImageUrl(heroProduct.main_image_url, { width: 480, height: 400, resize: 'contain' })} alt={heroProduct.name} width="360" height="300" decoding="async" onError={imageFallback} />}
        </section>)}
        {loading && <StoreSkeleton cards={6} />}
        {error && <div className="sf-notice is-error">{error}</div>}
        {home && <>
          <CategoryRail categories={home.categories} />
          <ProductRail title="Destacados" products={groups[0]} onAdd={onAdd} />
          {!!groups[0].length&&<GiftLinks/>}
          {home.sections.map((section,i) => <Fragment key={section.id || section.slug}>
            <ProductRail title={section.name} slug={section.slug} products={groups[i+1]} onAdd={onAdd} />
            {!groups[0].length&&i===0&&<GiftLinks/>}
          </Fragment>)}
          {!home.sections.length&&!groups[0].length&&<GiftLinks/>}
          {recent.length>0&&<Link className="sf-see" to="/productos?vista=recientes">Vistos recientemente <ChevronRight size={17}/></Link>}
          <Link className="sf-see" to="/productos">Ver todo el catálogo <ArrowRight size={18}/></Link>
          <section className="sf-confidence"><h2>Compra con confianza</h2><div>{STORE_COPY.trust.map((item) => { const Icon = item.key === 'delivery' ? Truck : item.key === 'warranty' ? ShieldCheck : MessageCircle; return <article key={item.key}><Icon size={21} /><span><strong>{item.title}</strong><small>{item.text}</small></span></article> })}</div></section>
        </>}
        <div className="sf-official">
          <details>
            <summary>{STORE_IDENTITY.question}</summary>
            <p>{STORE_IDENTITY.answer}</p>
          </details>
          <nav aria-label="Redes oficiales">
            {Object.entries(STORE_PROFILES).map(([name, url]) => <a key={name} href={url} target="_blank" rel="noopener noreferrer">{name}</a>)}
          </nav>
        </div>
      </>}
    </main>
    <StoreFooter />
  </>
}
function GiftLinks(){
  return <section className="sf-gifts"><h2><Gift size={22}/> Ideas para regalar</h2>
    <div>{[['peques','Para niños'],['ella','Para ella'],['el','Para él'],['todos','Por presupuesto']].map(([group,label])=>
      <Link key={group} to={'/productos?regalo='+group}>{label}<ChevronRight size={16}/></Link>)}</div>
  </section>
}
