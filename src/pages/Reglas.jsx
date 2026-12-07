import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'

const rules = [
  ['Antes de publicar', [
    'El precio sugerido es una referencia. Podés vender al precio que acuerdes con tu cliente.',
    'El precio mayorista no incluye el delivery.',
    'Al publicar, respetá las características reales del producto y usá información veraz.'
  ]],
  ['Al cerrar una venta', [
    'Consultá el stock y confirmá la entrega antes de comprometerte con el cliente.',
    'Envianos por WhatsApp el nombre y el número del cliente, el producto y el precio acordado.',
    'Camaraza contacta al cliente, coordina la entrega y cobra el pedido.'
  ]],
  ['Comisiones y garantías', [
    'Las ventas de reventa entregadas y cobradas se liquidan de lunes a domingo.',
    'El pago se realiza el lunes de 10:00 a 17:00. Si es feriado, se paga el martes en el mismo horario.',
    'La garantía depende de cada producto. Si hay una devolución o una garantía pendiente, la comisión queda en revisión.'
  ]]
]

export function Reglas() {
  return (
    <article className="cz-wrap cz-rules">
      <Link to="/reventa" className="cz-text-link"><ArrowLeft size={15} /> Cómo funciona</Link>
      <h1>Reglas de reventa</h1>
      <div className="cz-rule-list">{rules.map(([title, items]) => <section key={title}>
        <h2>{title}</h2><ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
      </section>)}</div>
      <Link className="cz-action" to="/catalogo">Entiendo, ir al catálogo <ArrowRight size={18} /></Link>
    </article>
  )
}
