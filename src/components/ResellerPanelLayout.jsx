import { Link, NavLink, useNavigate } from 'react-router-dom'
import { ArrowUpRight, Banknote, Bookmark, Home, LogOut, PackageSearch, Tag, TrendingUp, UserRound } from 'lucide-react'
import { CamarazaWordmark } from './ResellerPublicLayout'
import { signOut } from '../lib/roles'
import '../styles/reseller-workspace.css'

const navItems = [
  { to: '/panel', label: 'Inicio', icon: Home },
  { to: '/panel/ventas', label: 'Ventas', icon: PackageSearch },
  { to: '/panel/pagos', label: 'Pagos', icon: Banknote },
  { to: '/panel/progreso', label: 'Progreso', icon: TrendingUp },
  { to: '/panel/perfil', label: 'Perfil', icon: UserRound }
]

export function ResellerPanelLayout({ children }) {
  const navigate = useNavigate()

  const logout = async () => {
    await signOut()
    navigate('/login')
  }

  return (
    <div className="reseller-app-shell cz-panel-shell cam-workspace">
      <a className="cz-skip" href="#mi-panel">Saltar al contenido</a>
      <aside className="reseller-sidebar">
        <Link className="cz-brand" to="/" aria-label="Camaraza Store, inicio"><CamarazaWordmark /></Link>
        <p className="cz-panel-label">Mi cuenta</p>
        <nav className="reseller-nav" aria-label="Mi panel">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/panel'}><Icon size={18} /> {label}</NavLink>
          ))}
        </nav>
        <div className="cz-panel-tools">
          <Link to="/catalogo"><ArrowUpRight size={17} /> Ir al catálogo</Link>
          <Link to="/catalogo?guardados=1"><Bookmark size={17} /> Mis guardados</Link>
          <Link to="/precio-mayorista"><Tag size={17} /> Precio mayorista</Link>
        </div>
        <button className="reseller-logout" type="button" onClick={logout}>
          <LogOut size={18} /> Cerrar sesión
        </button>
      </aside>
      <div className="cz-panel-mobile-head">
        <Link className="cz-brand" to="/" aria-label="Camaraza Store, inicio"><CamarazaWordmark /></Link>
        <Link to="/catalogo">Catálogo <ArrowUpRight size={16} /></Link>
      </div>
      <main className="reseller-main" id="mi-panel" tabIndex="-1">{children}</main>
      <nav className="reseller-mobile-nav" aria-label="Mi panel">
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/panel'}><Icon size={18} /><span>{label}</span></NavLink>
        ))}
      </nav>
    </div>
  )
}
