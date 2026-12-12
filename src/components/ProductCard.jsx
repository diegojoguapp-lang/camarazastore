import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, Bookmark } from 'lucide-react'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { catalogAvailability, possibleProfit } from '../lib/resellerCatalog'
import { toggleSavedProduct } from '../lib/useSavedProducts'

export function ProductCard({ product, saved, priority }) {
  const { search } = useLocation()
  const availability = catalogAvailability(product)
  const profit = possibleProfit(product)
  return (
    <article className="cz-card">
      <div className="cz-card-photo">
        <img src={getDisplayImageUrl(product.main_image_url, { width: 700, height: 610, resize: 'contain' })}
          alt="" width="700" height="610" loading={priority ? 'eager' : 'lazy'} decoding="async" onError={imageFallback} />
      </div>
      <div className="cz-card-copy">
        <h2>{product.name}</h2>
        <span className={'cz-stock cz-stock-' + availability.state}>{availability.label}</span>
        <p className="cz-profit"><span>Posible ganancia</span><strong>{profit == null ? 'A consultar' : formatGs(profit)}</strong></p>
      </div>
      <div className="cz-card-actions">
        <Link className="cz-card-link" to={'/producto/' + product.slug} state={{ catalogSearch: search }} aria-label={'Ver producto: ' + product.name}>
          Ver producto <ChevronRight size={18} aria-hidden="true" />
        </Link>
        <button type="button" className="cz-save" aria-label={'Guardar ' + product.name} aria-pressed={saved} onClick={() => toggleSavedProduct(product.id)}>
          <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />{saved ? 'Guardado' : 'Guardar'}
        </button>
      </div>
    </article>
  )
}
