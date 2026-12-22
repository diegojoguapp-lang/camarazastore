import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowUpRight, Banknote, BookOpen, Boxes, Building2, ChartNoAxesColumnIncreasing,
  ChevronRight, CircleDollarSign, ClipboardList, CreditCard, GalleryHorizontal,
  LayoutDashboard, LockKeyhole, LogOut, Menu, PackageSearch, ReceiptText, Search,
  PackagePlus, Share2, ShoppingBag, Store, Tags, TrendingUp, Route, Truck, UserRound, Users, Video, X
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { ApplicationDot, ApplicationNoticeProvider } from './ApplicationNotice'
import { AdminSearch } from '../pages/admin/AdminSearch'
import '../pages/admin/adminWorkspace.css'
import '../pages/admin/desktop.css'

export { ResellerPublicLayout as Layout } from './ResellerPublicLayout'

const desks = [
  ['/admin/caja', 'Caja', CreditCard], ['/ventas-web', 'Ventas web', ReceiptText], ['/admin', 'Admin', LayoutDashboard]
]

const groups = [
  ['Operación', [
    ['/admin', 'Resumen', LayoutDashboard],
    ['/admin/operacion', 'Operación de hoy', Truck],
    ['/admin/logistica', 'Logística', Route],
    ['/admin/ventas', 'Ventas', ReceiptText],
    ['/admin/clientes', 'Clientes', Users],
    ['/admin/revendedores', 'Revendedores', UserRound]
  ]],
  ['Mercadería', [
    ['/admin/productos', 'Productos', Boxes],
    ['/admin/inventario', 'Inventario', PackageSearch],
    ['/admin/reposicion', 'Reposición', PackagePlus],
    ['/admin/compras', 'Compras', ShoppingBag],
    ['/admin/proveedores', 'Proveedores', Building2]
  ]],
  ['Finanzas', [
    ['/admin/finanzas', 'Cuentas', Banknote],
    ['/admin/finanzas?vista=movimientos', 'Movimientos', ClipboardList],
    ['/admin/ganancias', 'Ganancias', TrendingUp],
    ['/admin/facturacion', 'Facturación', ReceiptText],
    ['/admin/meta-mensual', 'Meta mensual', ChartNoAxesColumnIncreasing],
    ['/admin/gastos', 'Gastos', BookOpen],
    ['/admin/comisiones', 'Comisiones', CircleDollarSign],
    ['/admin/reportes', 'Reportes', ChartNoAxesColumnIncreasing]
  ]],
  ['Tienda y ajustes', [
    ['/admin/categorias-retail', 'Categorías', Tags],
    ['/admin/banners-retail', 'Banners', GalleryHorizontal],
    ['/admin/videos', 'Videos de ayuda', Video],
    ['/admin/redes', 'Redes sociales', Share2],
    ['/admin/seguridad', 'Cuentas y accesos', LockKeyhole],
    ['/admin/maquetas', 'Maquetas', LayoutDashboard]
  ]]
]
const destinations = [
  {path:'/admin/inventario?movimiento=nuevo',title:'Registrar movimiento de stock',group:'Acciones',Icon:Boxes},
  {path:'/admin/inventario/conteo',title:'Conteo rápido de stock',group:'Acciones',Icon:ClipboardList},
  {path:'/admin/productos/sin-terminar', title:'Productos sin terminar', group:'Mercadería', Icon:Boxes},
  {path:'/admin/ventas/nueva', title:'Crear pedido', group:'Acciones', Icon:ReceiptText},
  {path:'/admin/productos/nuevo', title:'Nuevo producto', group:'Acciones', Icon:Boxes},
  {path:'/admin/compras/nueva', title:'Nueva compra', group:'Acciones', Icon:ShoppingBag},
  {path:'/admin/comisiones/pagos', title:'Pagos de comisiones', group:'Finanzas', Icon:ClipboardList},
  ...desks.slice(0,2).map(([path,title,Icon]) => ({path,title,Icon,group:'Puestos'})),
  ...groups.flatMap(([group, items]) => items.map(([path,title,Icon]) => ({path,title,group,Icon})))
]

function AdminNavigation({ onNavigate, onLogout, current, profile }) {
  return <>
    <nav className="cz-admin-nav" aria-label="Secciones administrativas">
      <section className="desk-selector">
        <h2>Puestos de trabajo</h2>
        <div>{desks.map(([path,label]) => <Link key={path} className={label === 'Admin' ? 'current-desk' : ''} to={path} onClick={onNavigate}>{label}</Link>)}</div>
      </section>
      {groups.map(([group,items]) => <section key={group}>
        <h2>{group}</h2>
        {items.map(([path,label,Icon]) =>
          <Link key={path} to={path} className={current?.path === path ? 'active' : undefined}
            aria-current={current?.path === path ? 'page' : undefined} onClick={onNavigate}>
            <Icon size={16} aria-hidden="true" /><span>{label}</span>
            {path === '/admin/revendedores' && <ApplicationDot/>}
          </Link>
        )}
      </section>)}
      <details className="catalog-previews"><summary>Vista previa de catálogos</summary>
      <Link to="/catalogo" onClick={onNavigate}><Store size={17} /> Catálogo de reventa <ArrowUpRight size={14} /></Link>
      <a href="https://www.camarazastore.com" target="_blank" rel="noreferrer"><Store size={17}/> Tienda minorista <ArrowUpRight size={14}/></a>
      <Link to="/admin/catalogo-mayorista" onClick={onNavigate}><Store size={17}/> Catálogo mayorista</Link></details>
    </nav>
    <div className="cz-admin-rail-foot">
      <span className="desk-user">{profile?.full_name || profile?.email || 'Administración'}</span>
      <button type="button" onClick={onLogout}><LogOut size={17} /> Cerrar sesión</button>
    </div>
  </>
}

export function AdminLayout({ children, profile }) {
  const [overlay, setOverlay] = useState(null)
  const [logoutError, setLogoutError] = useState('')
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const draftDesk = pathname.replace(/\/$/, '') === '/admin/productos/sin-terminar'
  const params = new URLSearchParams(search)
  const activePath = pathname === '/admin/finanzas' && (params.has('pedido') || params.has('gasto') || params.get('vista') === 'movimientos') ? pathname + '?vista=movimientos' : pathname
  const menu = useRef(null)
  const close = () => setOverlay(null)
  const current = groups.flatMap(([group,items]) => items.map(([path,title]) => ({path,title,group})))
    .find(({path}) => activePath === path || (path !== '/admin' && pathname.startsWith(path + '/')))

  useEffect(() => {
    function shortcut(event) {
      if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'k' || event.altKey) return
      if (document.querySelector('[aria-modal="true"],dialog[open]') && overlay !== 'search') return
      event.preventDefault()
      setOverlay(visible => visible === 'search' ? null : 'search')
    }
    window.addEventListener('keydown',shortcut)
    return () => window.removeEventListener('keydown',shortcut)
  }, [overlay])
  useEffect(() => { setOverlay(null) }, [pathname])
  useEffect(() => {
    if (overlay !== 'menu') return
    const dialog = menu.current
    dialog.showModal()
    return () => dialog.close()
  }, [overlay])

  async function logout() {
    close()
    setLogoutError('')
    try {
      if (supabase) {
        const { error } = await supabase.auth.signOut()
        if (error) throw error
      }
      navigate('/login')
    } catch {
      setLogoutError('No se pudo cerrar la sesión. Volvé a intentarlo.')
    }
  }

  return <ApplicationNoticeProvider><div className={'admin-shell ax-shell cz-admin' + (draftDesk ? ' cz-draft-desk' : '')}>
    <a className="cz-admin-skip" href="#cz-admin-content">Ir al contenido</a>
    <aside className="cz-admin-rail">
      <Link className="cz-admin-brand" to="/admin" aria-label="Camaraza Store · Resumen">
        <span>Camaraza<span className="cz-brand-stop">.</span></span><small>Administración</small>
      </Link>
      <AdminNavigation current={current} profile={profile} onLogout={logout} />
    </aside>
    <div className="admin-main ax-main cz-admin-main">
      <header className="cz-admin-bar">
        <button className="cz-menu-button" type="button" aria-label="Abrir navegación" onClick={() => setOverlay('menu')}><Menu size={21} /></button>
        {draftDesk && <Link className="draft-wordmark" to="/admin" aria-label="Camaraza · Administración">Camaraza<span>.</span></Link>}
        <div className="cz-admin-crumb"><span>{current?.group || 'Administración'}</span><ChevronRight size={14} /><strong>{current?.title || 'Resumen'}</strong></div>
        <button className="cz-admin-search-trigger" type="button" onClick={() => setOverlay('search')} aria-haspopup="dialog">
          <Search size={17}/><span>Buscar en todo Camaraza</span><kbd>{/Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '') ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
      </header>
      {logoutError && <div className="error-box" role="alert">{logoutError}</div>}
      <main id="cz-admin-content" tabIndex="-1">{children}</main>
    </div>
    {overlay === 'menu' && <dialog ref={menu} className="cz-admin-mobile-nav" aria-label="Navegación administrativa" onCancel={close} onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className="cz-mobile-nav-inner">
        <div className="cz-mobile-nav-heading"><strong>Administración</strong><button type="button" aria-label="Cerrar navegación" onClick={close}><X size={20}/></button></div>
        <AdminNavigation current={current} profile={profile} onNavigate={close} onLogout={logout} />
      </div>
    </dialog>}
    {overlay === 'search' && <AdminSearch destinations={destinations} onClose={close} />}
  </div></ApplicationNoticeProvider>
}
