import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Bookmark } from 'lucide-react'
import { calculateProfit, formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { catalogAvailability } from '../lib/resellerCatalog'
import { toggleSavedProduct } from '../lib/useSavedProducts'

export function ProductCard({ product, saved, priority }) {
  const { search } = useLocation()
  const availability = catalogAvailability(product)
  return (
    <article className="cz-card">
      <Link className="cz-card-link" to={'/producto/' + product.slug} state={{ catalogSearch: search }}>
        <div className="cz-card-photo">
          <img src={getDisplayImageUrl(product.main_image_url, { width: 700, height: 610, resize: 'contain' })}
            alt="" width="700" height="610" loading={priority ? 'eager' : 'lazy'} decoding="async" onError={imageFallback} />
        </div>
        <div className="cz-card-copy">
          <span className={'cz-stock cz-stock-' + availability.state}>{availability.label}</span>
          <h2>{product.name}</h2>
          <div className="cz-card-prices">
            <div><span>Posible ganancia</span><strong>{formatGs(calculateProfit(product))}</strong></div>
            <div><span>Precio mayorista</span><b>{formatGs(product.wholesale_price)}</b></div>
          </div>
          <span className="cz-card-open">Ver producto <ArrowUpRight size={15} aria-hidden="true" /></span>
        </div>
      </Link>
      <button type="button" className="cz-save" aria-label={'Guardar ' + product.name} title={saved ? 'Quitar de guardados' : 'Guardar producto'} aria-pressed={saved} onClick={() => toggleSavedProduct(product.id)}>
        <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
    </article>
  )
}
