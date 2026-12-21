import { Star, ShopContext } from '../collection'
import { useContext } from 'react'
import { ArrowLeft, Minus, Plus, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getRetailProductBySlug } from '../../lib/storefrontApi'
import { copyToClipboard, formatGs } from '../../lib/utils'
import { ProductGallery } from '../components/ProductGallery'
import { canAdd, ProductRail, stockText } from '../components/ProductCard'
import { StoreFooter, StoreSkeleton } from '../components/StoreChrome'
import { getPublicProductUrl, STORE_COPY } from '../config'
import { useStoreSeo } from '../seo'
import { productSeo, unavailableSeo, categoryLabel } from '../metadata'

function Description({ text }) {
  const blocks = String(text || '').split(/\n{2,}/).map((block) => block.trim()).filter(Boolean)
  if (!blocks.length) return null
  return <section className="sf-description"><h2>Descripción</h2>{blocks.map((block, index) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean)
    if (lines.length > 1) return <ul key={index}>{lines.map((line, item) => <li key={item}>{line.replace(/^[•✓✅📌📦-]+\s*/u, '')}</li>)}</ul>
    return <p key={index}>{block}</p>
  })}</section>
}

export function ProductPage({ onAdd, onOpenCart }) {
  const { slug } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [quantity, setQuantity] = useState(1)
  const shop = useContext(ShopContext)
  const product = data?.product
  const canonical = getPublicProductUrl(slug)
  useStoreSeo(product ? productSeo(product) : loading || error ? null : unavailableSeo('Producto no disponible', canonical), canonical)

  useEffect(() => {
    let active = true
    setLoading(true); setError(''); setNotice(''); setQuantity(1)
    getRetailProductBySlug(slug).then((result) => active && setData(result)).catch((reason) => active && setError(reason.message)).finally(() => active && setLoading(false))
    return () => { active = false }
  }, [slug])

  const visit=shop?.visit
  useEffect(()=>{if(product?.id)visit?.(product.id)},[product?.id,visit])
  if (loading) return <main className="sf-main"><StoreSkeleton cards={4} /></main>
  if (error || !product) return <main className="sf-main"><button className="sf-back" onClick={() => navigate(-1)}><ArrowLeft size={18} /> Volver</button><div className="sf-empty"><strong>Producto no disponible</strong><p>{error || 'Este enlace ya no corresponde a un producto publicado.'}</p><Link to="/">Ir al inicio</Link></div></main>
  const compare = Number(product.retail_compare_at_price || 0)

  const share = async () => {
    const url = getPublicProductUrl(product.slug)
    try {
      if (navigator.share) await navigator.share({ title: product.name, text: 'Mirá este producto en Camaraza Store', url })
      else { await copyToClipboard(url); setNotice('Enlace copiado') }
    } catch (reason) {
      if (reason?.name !== 'AbortError') setNotice('No se pudo compartir el enlace.')
    }
  }
  const inCart=shop?.cart.find(item=>item.id===product.id)?.quantity||0
  const canIncrease=canAdd(product,inCart+quantity)
  const buyNow = () => { if (inCart || onAdd(product,quantity)) onOpenCart() }

  return <>
    <main className="sf-main sf-product-page">
      <button className="sf-back" type="button" onClick={() => navigate(-1)}><ArrowLeft size={18} /> Volver</button>
      <div className="sf-product-layout">
        <ProductGallery key={slug} product={product} />
        <section className="sf-product-details">
          <nav className="sf-product-category" aria-label="Ruta del producto">
            <Link to="/">Inicio</Link> / <Link to="/productos">Productos</Link>
            {product.category_slug && product.category_name && <> / <Link to={`/categoria/${product.category_slug}`}>{categoryLabel(product.category_name)}</Link></>}
          </nav>
          <div className="sf-product-heading"><h1>{product.name}</h1><Star product={product}/><button type="button" onClick={share} aria-label="Compartir producto"><Share2 size={19} /></button></div>
          {(product.brand || product.model) && <p className="sf-product-meta">{[product.brand, product.model].filter(Boolean).join(' · ')}</p>}
          {compare > product.retail_price && <span className="sf-detail-compare">{formatGs(compare)}</span>}
          <strong className="sf-detail-price">{formatGs(product.retail_price)}</strong>
          {stockText(product) && <span className="sf-detail-stock is-out">{stockText(product)}</span>}
          {product.track_inventory!==false && product.available_stock_quantity>0 && product.available_stock_quantity<=3 && <p className="sf-limited">{product.available_stock_quantity===1?'Última unidad':'Quedan '+product.available_stock_quantity+' unidades'}</p>}
          <div className="sf-buy-controls"><div className="sf-quantity"><button type="button" disabled={quantity===1} aria-label="Disminuir" onClick={() => setQuantity((value) => Math.max(1, value - 1))}><Minus size={17} /></button><span>{quantity}</span><button type="button" disabled={!canAdd(product,inCart+quantity+1)} aria-label="Aumentar" onClick={() => setQuantity((value) => canAdd(product, value + 1) ? value + 1 : value)}><Plus size={17} /></button></div><button className="sf-primary-button" type="button" disabled={!canIncrease} onClick={() => {if(onAdd(product,quantity))setQuantity(1)}}>{inCart?'Agregar más':'Agregar al carrito'}</button></div>
          {inCart
            ? <button className="sf-whatsapp-button" type="button" onClick={onOpenCart}>Ver carrito · {inCart} de este producto</button>
            : <button className="sf-whatsapp-button" type="button" disabled={!canAdd(product, quantity)} onClick={buyNow}>Comprar por WhatsApp</button>}
          {notice && <div className="sf-notice is-warning" role="status">{notice}</div>}
          <div className="sf-trust-grid"><div><strong>Garantía</strong><span>{product.warranty || STORE_COPY.defaultWarranty}</span></div><div><strong>Delivery</strong><span>{product.delivery_included ? 'Incluido' : STORE_COPY.delivery}{product.delivery_time ? ` · ${product.delivery_time}` : ''}</span></div><div><strong>Pago</strong><span>{STORE_COPY.payment}</span></div></div>
        </section>
      </div>
      <Description text={product.public_description} />
      <ProductRail title="También te puede interesar" slug={product.category_slug} products={data.related} onAdd={onAdd} />
    </main>
    <div className="sf-mobile-buy"><strong>{formatGs(product.retail_price*(inCart||quantity))}</strong><button type="button" disabled={!inCart&&!canIncrease} onClick={buyNow}>{inCart?'Ver carrito ('+inCart+')':canIncrease?'Comprar':'Sin stock'}</button></div>
    <StoreFooter />
  </>
}
