import '../styles/order-flows.css'
import { getSocialLinks } from '../lib/api'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CirclePlay, Instagram, MessageCircle, ReceiptText, ShoppingBag, Tag } from 'lucide-react'
import { contactLink } from '../lib/resellerContact'
import '../styles/reseller-catalog.css'

export function PortalLinks({profile}) {
  const [whatsapp, setWhatsapp] = useState(() => contactLink())
  useEffect(() => {
    let active = true
    getSocialLinks().then(links => {
      if (active && /^https?:\/\//i.test(links.whatsapp || '')) setWhatsapp(links.whatsapp)
    }).catch(() => {})
    return () => { active = false }
  }, [])
  return <nav aria-label="Reventa Camaraza">
        <Link className="featured" to="/catalogo"><ShoppingBag/>Ver catálogo</Link>
        <Link to="/precio-mayorista"><Tag/>Precio mayorista</Link>
        {profile.role === 'reseller' && <Link to="/panel/ventas"><ReceiptText/>Mis ventas</Link>}
        <Link to="/ayuda"><CirclePlay/>Videos de ayuda</Link>
        {whatsapp ? <a href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle/>Contactar por WhatsApp</a> : <Link to="/redes"><MessageCircle/>Contactar por WhatsApp</Link>}
        <Link to="/redes"><Instagram/>Redes sociales</Link>
        <Link to="/reglas"><BookOpen/>Reglas para revendedores</Link>
      </nav>
}
export function PortalHome({profile}) {
  return <main className="reventa-links">
    <div><h1>RE-VENTA<br/>CAMARAZA<br/>STORE</h1><PortalLinks profile={profile}/></div>
  </main>
}
