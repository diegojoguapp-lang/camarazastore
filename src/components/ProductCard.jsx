import { Link, useLocation } from 'react-router-dom'
import { Bookmark, ChevronRight, ShoppingBag } from 'lucide-react'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { catalogAvailability, resalePrices } from '../lib/resellerCatalog'
import { toggleSavedProduct } from '../lib/useSavedProducts'

export function ProductCard({ product, saved, priority }) {
  const { pathname, search } = useLocation()
  const availability = catalogAvailability(product)
  const { base, profit } = resalePrices(product)
  const path = '/producto/' + product.slug
  const remember = () => { try { sessionStorage.setItem('catalogScroll:' + pathname + search, String(window.scrollY)) } catch { /* navegación privada */ } }
  return <article className="cz-card">
    <div className="cz-card-photo">
      <img src={getDisplayImageUrl(product.main_image_url, { width: 700, height: 610, resize: 'contain' })}
        alt="" width="700" height="610" loading={priority ? 'eager' : 'lazy'} decoding="async" onError={imageFallback} />
    </div>
    <div className="cz-card-copy">
      <h2><Link className="cz-card-link" to={path} onClick={remember} state={{ catalogSearch: search, from: pathname }}><span>{product.name}</span></Link></h2>
      <span className={'cz-stock cz-stock-' + availability.state}>{availability.label}</span>
    </div>
    <Link className="cz-profit cz-profit-link" to={path + '#ganancia'} onClick={remember} state={{ catalogSearch: search, from: pathname }}
      aria-label={'Ver posible ganancia de ' + product.name + ': ' + (profit == null ? 'A consultar' : formatGs(profit))}>
      <span>Posible ganancia</span><strong>{profit == null ? 'A consultar' : formatGs(profit)}</strong>
      <ChevronRight size={17} aria-hidden="true" />
    </Link>
    <dl className="cz-card-prices"><div><dt>Precio base:</dt><dd>{base == null ? 'A consultar' : formatGs(base)}</dd></div></dl>
    <Link className="cz-load-order" to={path + '/cargar-venta'} onClick={remember}
      state={{ catalogSearch: pathname === '/catalogo' ? search : '', own: product.own }}
      aria-label={'Cargar venta de ' + product.name}>
      <ShoppingBag size={17} aria-hidden="true" /> Cargar venta
    </Link>
    <button type="button" className="cz-save" aria-label={'Guardar ' + product.name} aria-pressed={saved} onClick={() => toggleSavedProduct(product.id)}>
      <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  </article>
}
