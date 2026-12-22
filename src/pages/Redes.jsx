import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle, Instagram, Facebook, Music2, Store } from 'lucide-react'
import { STORE_NAME, STORE_ORIGIN } from '../storefront/config'
import { getSocialLinks } from '../lib/api'
import { contactLink } from '../lib/resellerContact'

const whatsapp = contactLink('Hola, quiero información para ser revendedor de Camaraza Store.')

export function Redes() {
  const navigate = useNavigate()
  const [links, setLinks] = useState(null)

  useEffect(() => {
    getSocialLinks().then(setLinks)
  }, [])

  const goBack = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate('/')
  }

  const socialItems = [
    { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, href: links?.whatsapp || whatsapp, primary: true },
    { key: 'instagram', label: 'Instagram', icon: Instagram, href: links?.instagram },
    { key: 'tiktok', label: 'TikTok', icon: Music2, href: links?.tiktok },
    { key: 'facebook', label: 'Facebook', icon: Facebook, href: links?.facebook }
  ].filter((item) => item.href)

  return (
    <div className="page">
      <section className="container narrow">
        <button className="back-link plain-back" type="button" onClick={goBack}>← Volver</button>
        <div className="panel centered-panel">
          <h1>Redes y contacto</h1>
          <p>{socialItems.length ? 'Escribinos o seguí las novedades de Camaraza.' : links ? 'Todavía no hay canales de contacto publicados.' : 'Cargando canales de contacto…'}</p>
          <div className="button-stack">
            {socialItems.map(({ key, label, icon: Icon, href, primary }) => (
              <a key={key} className={`${primary ? 'primary-button' : 'secondary-button'} big full`} href={href} target="_blank" rel="noreferrer">
                <Icon size={18} />
                {label}
              </a>
            ))}
            <a className="secondary-button big full" href={STORE_ORIGIN + '/'}>
              <Store size={18} aria-hidden="true" /> Comprar en {STORE_NAME}
            </a>
          </div>
        </div>
      </section>
    </div>
  )
}
