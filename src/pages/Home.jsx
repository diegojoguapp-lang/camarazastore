import { ArrowRight, Bookmark, Download, PlaySquare } from 'lucide-react'
import { Link } from 'react-router-dom'
import despachoSmall from '../assets/despacho-640.webp'
import despachoLarge from '../assets/despacho-1280.webp'

const resources = [
  { to: '/catalogo?guardados=1', title: 'Mis guardados', detail: 'Volvé a los productos que elegiste.', icon: Bookmark },
  { to: '/materiales', title: 'Material para publicar', detail: 'Encontrá fotos, videos y textos de venta.', icon: Download },
  { to: '/ayuda', title: 'Videos de ayuda', detail: 'Seguí las guías de reventa paso a paso.', icon: PlaySquare }
]

export function Home() {
  return (
    <div className="cz-home cz-wrap">
      <section className="cz-home-hero" aria-labelledby="titulo-inicio">
        <div className="cz-hero-copy">
          <h1 id="titulo-inicio">Revendé con<br /><em>Camaraza.</em></h1>
          <p>Elegí qué vender, consultá tu ganancia y llevate las fotos para publicar. Todo desde el catálogo.</p>
          <div className="cz-hero-actions">
            <Link className="cz-action" to="/catalogo">Explorar catálogo <ArrowRight size={19} /></Link>
            <Link className="cz-text-link" to="/reventa">Cómo empezar</Link>
          </div>
        </div>
        <img className="cz-hero-photo" src={despachoLarge} srcSet={`${despachoSmall} 640w, ${despachoLarge} 1280w`}
          sizes="(max-width: 640px) 92vw, (min-width: 1350px) 654px, 50vw"
          alt="Cajas de cartón con la cinta roja de Camaraza sobre una mesa de despacho" width="1280" height="853" fetchpriority="high" />
      </section>
      <section className="cz-resources" aria-labelledby="herramientas">
        <h2 id="herramientas">Herramientas de reventa</h2>
        <div className="cz-resource-list">
          {resources.map(({ to, title, detail, icon: Icon }) => (
            <Link key={to} to={to} className="cz-resource">
              <Icon className="cz-resource-icon" size={23} strokeWidth={1.5} aria-hidden="true" />
              <span><strong>{title}</strong><small>{detail}</small></span>
              <ArrowRight className="cz-resource-arrow" size={19} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
