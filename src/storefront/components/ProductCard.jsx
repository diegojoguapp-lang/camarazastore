import { useContext } from 'react'
import { Star, ShopContext } from '../collection'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatGs, getDisplayImageUrl, imageFallback } from '../../lib/utils'

export function stockText(product) {
  if (product.track_inventory === false) return ''
  const amount = Number(product.available_stock_quantity || 0)
  if (amount <= 0) return 'Sin stock'
  return ''
}

export function canAdd(product, quantity = 1) {
  return product.track_inventory === false || Number(product.available_stock_quantity || 0) >= quantity
}

export function ProductCard({ product, onAdd, compact = false }) {
  const shop=useContext(ShopContext)
  const quantity=shop?.cart.find(p=>p.id===product.id)?.quantity||0
  const compare = Number(product.retail_compare_at_price || 0)
  const hasCompare = compare > Number(product.retail_price || 0)
  return (
    <article className={`sf-product-card${compact ? ' is-compact' : ''}`}>
      <Link className="sf-product-link" to={`/producto/${product.slug}`} aria-label={`Ver ${product.name}`}>
        <span className="sf-product-media">
          <img src={getDisplayImageUrl(product.main_image_url, { width: 420, height: 420, resize: 'contain' })} alt={product.name} width="420" height="420" loading="lazy" decoding="async" onError={imageFallback} />
          {hasCompare&&<small className="sf-discount">−{Math.round((1-product.retail_price/compare)*100)}%</small>}
        </span>
        <span className="sf-product-content">
          <span className="sf-product-title">{product.name}</span>
          <span className="sf-card-prices"><strong>{formatGs(product.retail_price)}</strong>{hasCompare && <s>{formatGs(compare).replace(' Gs.','')}</s>}</span>
          {stockText(product) && <span className="sf-stock is-out">{stockText(product)}</span>}
        </span>
      </Link>
      <Star product={product}/>
      {quantity?<div className="sf-counter"><button type="button" aria-label={'Restar '+product.name} onClick={()=>shop.updateQuantity(product.id,quantity-1)}>{quantity===1?<Trash2 size={17}/>:<Minus size={17}/>}</button><b>{quantity}</b><button type="button" aria-label={'Sumar '+product.name} disabled={!canAdd(product,quantity+1)} onClick={()=>onAdd(product)}><Plus size={18}/></button></div>:<button className="sf-quick-add" type="button" aria-label={`Agregar ${product.name} al carrito`} disabled={!canAdd(product)} onClick={() => onAdd(product)}>
        {canAdd(product)?<><Plus size={18} /> Agregar</>:'Sin stock'}
      </button>}
    </article>
  )
}

export function ProductRail({ title, slug, products, onAdd }) {
  if (!products?.length) return null
  return (
    <section className="sf-section">
      <div className="sf-section-heading">
        <h2>{title}</h2>
        {<Link to={slug?`/categoria/${slug}`:'/productos'}>Ver todos <span aria-hidden="true">›</span></Link>}
      </div>
      <div className="sf-product-rail">
        {products.map((product) => <ProductCard key={product.id} product={product} onAdd={onAdd} compact />)}
      </div>
    </section>
  )
}
