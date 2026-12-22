import { useLayoutEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { House, LayoutGrid, Store, ReceiptText, UserRound, MessageCircle, ChevronRight } from 'lucide-react'
import '../styles/seller.css'

const tabs = [
  ['/panel','Inicio',House], ['/catalogo','Catálogo',LayoutGrid], ['/panel/tienda','Mi tienda',Store],
  ['/panel/ventas','Ventas',ReceiptText], ['/panel/cuenta','Cuenta',UserRound]
]

export function SellerShell({ children, catalog = false }) {
  const { pathname } = useLocation()
  useLayoutEffect(() => { window.scrollTo(0, 0) }, [pathname])
  const active = pathname === '/panel' || pathname === '/' || pathname.includes('/ideas') ? 0
    : pathname.endsWith('/cargar-venta') ? 3 : catalog ? 1 : pathname.startsWith('/panel/tienda') ? 2 : /^\/panel\/(ventas|pedidos|pagos|ganancias|hoy)/.test(pathname) ? 3 : 4
  return <div className="rs-shell">
    <a className="cz-skip" href="#mi-panel">Saltar al contenido</a>
    {!catalog && <header className="rs-top"><div>
      <Link to="/panel" className="rs-brand">Camaraza<span>.</span></Link>
      {pathname !== '/panel/asistente' && <Link to="/panel/asistente"><MessageCircle size={18}/> Asistente</Link>}
    </div></header>}
    <main id="mi-panel" tabIndex="-1" className={catalog ? 'cz-public rs-catalog' : 'rs-content'}>{children}</main>
    <nav className="rs-nav" aria-label="Mi panel"><div>{tabs.map(([path,title,Icon],i) =>
      <Link key={path} to={path} aria-current={active === i ? 'page' : undefined}><Icon size={21}/>{title}</Link>)}</div></nav>
  </div>
}

export function Load({ resource, children }) {
  if (resource.error) return <p className="rs-notice" role="alert">{resource.error} <button type="button" onClick={resource.reload}>Reintentar</button></p>
  if (resource.data === undefined) return <p role="status">Cargando…</p>
  return children(resource.data)
}

export function Row({ icon: Icon, title, hint, photo, amount, to, onClick }) {
  const Tag = to ? Link : 'button'
  return <Tag className="rs-row" {...(to ? { to } : { type:'button', onClick })}>
    {Icon ? <span className="rs-icon"><Icon size={19}/></span> : photo ? <img src={photo} loading="lazy" alt=""/> : null}
    <span>{title}{hint && <small>{hint}</small>}</span>{amount && <b>{amount}</b>}<ChevronRight size={17}/>
  </Tag>
}
