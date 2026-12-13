import { Link, useLocation } from 'react-router-dom'
import { Bookmark, ChevronRight } from 'lucide-react'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { catalogAvailability, resalePrices } from '../lib/resellerCatalog'
import { toggleSavedProduct } from '../lib/useSavedProducts'

export function ProductCard({ product, saved, priority }) {
  const { search } = useLocation()
  const availability = catalogAvailability(product)
  const { base, suggested, profit } = resalePrices(product)
  const path = '/producto/' + product.slug
  return <article className="cz-card">
    <div className="cz-card-photo">
      <img src={getDisplayImageUrl(product.main_image_url, { width: 700, height: 610, resize: 'contain' })}
        alt="" width="700" height="610" loading={priority ? 'eager' : 'lazy'} decoding="async" onError={imageFallback} />
    </div>
    <div className="cz-card-copy">
      <h2><Link className="cz-card-link" to={path} state={{ catalogSearch: search }}><span>{product.name}</span></Link></h2>
      <span className={'cz-stock cz-stock-' + availability.state}>{availability.label}</span>
    </div>
    <dl className="cz-card-prices">
      <div><dt>Precio base</dt><dd>{base == null ? 'A consultar' : formatGs(base)}</dd></div>
      <div><dt>Precio sugerido</dt><dd>{suggested == null ? 'A consultar' : formatGs(suggested)}</dd></div>
    </dl>
    <Link className="cz-profit cz-profit-link" to={path + '#ganancia'} state={{ catalogSearch: search }}
      aria-label={'Ver posible ganancia de ' + product.name + ': ' + (profit == null ? 'A consultar' : formatGs(profit))}>
      <span>Posible ganancia</span><strong>{profit == null ? 'A consultar' : formatGs(profit)}</strong>
      <ChevronRight size={17} aria-hidden="true" />
    </Link>
    <button type="button" className="cz-save" aria-label={'Guardar ' + product.name} aria-pressed={saved} onClick={() => toggleSavedProduct(product.id)}>
      <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  </article>
}
