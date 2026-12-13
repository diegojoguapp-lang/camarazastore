import { Bookmark, UserRound } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { contactLink } from '../lib/resellerContact'

export function CamarazaWordmark() {
  return <span className="cz-wordmark">CAMARAZA<span>STORE</span></span>
}

export function ResellerPublicLayout({ children }) {
  const { pathname, search } = useLocation()
  const saved = pathname === '/catalogo' && new URLSearchParams(search).get('guardados') === '1'
  const shop = pathname.startsWith('/producto/') || pathname === '/catalogo'
  const catalog = shop && !saved
  const whatsapp = contactLink('Hola, quiero información sobre la reventa en Camaraza Store.')

  return (
    <div className="cz-public">
      <a className="cz-skip" href="#contenido">Saltar al contenido</a>
      <header className="cz-header">
        <div className="cz-wrap cz-masthead">
          <Link to="/" className="cz-brand" aria-label="Camaraza Store, inicio">
            {shop ? <span className="cz-resale-logo">Camaraza<span>.</span></span> : <CamarazaWordmark />}
          </Link>
          <nav className="cz-nav" aria-label="Navegación principal">
            <Link to="/catalogo" aria-current={catalog ? 'page' : undefined}>Catálogo</Link>
            <NavLink to="/reventa">Cómo funciona</NavLink>
            <NavLink to="/ayuda">Ayuda</NavLink>
          </nav>
          <div className="cz-account-links">
            <Link to="/catalogo?guardados=1" className="cz-saved-link" aria-label="Productos guardados" aria-current={saved ? 'page' : undefined}>
              <Bookmark size={18} aria-hidden="true" /><span>Guardados</span>
            </Link>
            <NavLink to="/login" className="cz-account-link"><UserRound size={17} aria-hidden="true" />Mi cuenta</NavLink>
          </div>
        </div>
      </header>
      <main id="contenido" tabIndex="-1">{children}</main>
      <footer className="cz-footer">
        <div className="cz-wrap">
          <Link to="/" className="cz-brand" aria-label="Camaraza Store, inicio"><CamarazaWordmark /></Link>
          <nav aria-label="Información para revendedores">
            <Link to="/materiales">Materiales</Link><Link to="/reglas">Reglas de reventa</Link><Link to="/redes">Redes y contacto</Link>
            {whatsapp && <a href={whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>}
          </nav>
        </div>
      </footer>
    </div>
  )
}
