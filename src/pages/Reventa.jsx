import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { contactLink } from '../lib/resellerContact'

const steps = [
  { title: 'Elegí y publicá', text: 'Buscá un producto, compará el precio mayorista con el sugerido y descargá su material. Podés publicar las fotos y la descripción en tus estados, redes o grupos.' },
  { title: 'Confirmá el pedido', text: 'Cuando tengas un cliente interesado, consultanos el stock y el plazo de entrega. Pasanos por WhatsApp el producto, el precio acordado y los datos del cliente.' },
  { title: 'Seguí tu comisión', text: 'Camaraza coordina la entrega y el cobro. Cuando la venta se entrega y no hay reclamos pendientes, podés consultar la comisión en tu panel.' }
]

export function Reventa() {
  const whatsapp = contactLink('Hola, quiero empezar a revender con Camaraza Store.')
  return (
    <article className="cz-wrap cz-guide">
      <header>
        <h1>Cómo funciona<br />la reventa</h1>
        <p>Vendé productos de Camaraza sin tener stock propio. Vos elegís qué ofrecer y cuánto cobrar.</p>
        <Link className="cz-action" to="/catalogo">Ver catálogo <ArrowRight size={18} /></Link>
      </header>
      <div>
        <ol className="cz-guide-steps">
          {steps.map(({ title, text }) => <li key={title}><h2>{title}</h2><p>{text}</p></li>)}
        </ol>
        <div className="cz-guide-links">
          <Link to="/reglas">Leer las reglas de reventa <ArrowRight size={16} /></Link>
          {whatsapp ? <a href={whatsapp} target="_blank" rel="noreferrer">Consultar por WhatsApp <ArrowRight size={16} /></a> : <Link to="/redes">Canales de contacto <ArrowRight size={16} /></Link>}
        </div>
      </div>
    </article>
  )
}
