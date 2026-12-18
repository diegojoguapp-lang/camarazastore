import { useState } from 'react'
import { Banknote, Copy, Eye, LockKeyhole, MessageCircle, Package, Pencil, Truck, UserRound } from 'lucide-react'
import { deliveryTypes, orderPhone } from '../lib/whatsappOrder'
import { copyToClipboard, formatGs } from '../lib/utils'

export function OrderSummary({ product, order, amounts, edit }) {
  const lines = [
    [0, UserRound, 'Cliente', order.client + ' · ' + order.phone],
    [0, Package, order.qty + ' × ' + product.name, formatGs(order.price) + ' por unidad'],
    [1, Truck, deliveryTypes[order.route], amounts.shipping ? order.city + ' · ' + (amounts.fee ? formatGs(amounts.fee) : 'Sin costo') : 'Retiro sin costo de envío'],
    [2, Banknote, 'Pago y factura', [
      amounts.cash ? 'Efectivo' : 'Transferencia', amounts.needsChange && 'Vuelto de ' + formatGs(amounts.change),
      order.invoice === 'yes' ? 'Factura para ' + order.business : 'Sin factura'
    ].filter(Boolean).join(' · ')]
  ]
  return <>
    <h2>Revisá el pedido</h2>
    <div className="wo-summary">
      {lines.map(([step, Icon, title, description]) => <div key={title}>
        <Icon size={19}/><div><strong>{title}</strong><p>{description}</p></div>
        <button type="button" className="wo-link" onClick={() => edit(step)} aria-label={'Editar ' + title}><Pencil size={14}/> Editar</button>
      </div>)}
    </div>
  </>
}

function MessageLine({ text }) {
  const end = text.indexOf('*', 1)
  return text.startsWith('*') && end > 1 ? <div><b>{text.slice(1, end)}</b>{text.slice(end + 1)}</div> : <div>{text}</div>
}

export function OrderPreview({ message, canCopy }) {
  const [result, setResult] = useState('')
  async function copy() {
    try { setResult(await copyToClipboard(message) ? 'copied' : 'manual') }
    catch { setResult('manual') }
  }
  return <aside className="wo-preview" aria-label="Vista previa de WhatsApp">
    <h2><Eye size={20}/> Vista previa de WhatsApp</h2>
    <div className="wo-chat">
      <div className="wo-contact">
        <span>C<span>.</span></span>
        <div><strong>Camaraza Store</strong><small>{orderPhone}</small></div>
        <MessageCircle size={22}/>
      </div>
      <div className="wo-wall">
        <div className="wo-message">
          {message.split('\n\n').map((group, i) => <div key={i}>
            {group.split('\n').map((line, j) => <MessageLine key={j} text={line}/>)}
          </div>)}
        </div>
      </div>
    </div>
    <p><LockKeyhole size={15}/>Tu ganancia y el precio base quedan fuera del mensaje.</p>
    {canCopy && <>
      <button type="button" className="wo-secondary" onClick={copy}><Copy size={16}/> Copiar mensaje</button>
      {result === 'copied' && <p role="status">Mensaje copiado.</p>}
      {result === 'manual' && <label className="wo-field">Seleccioná y copiá el mensaje
        <textarea readOnly rows={5} value={message} onFocus={event => event.target.select()}/>
      </label>}
    </>}
  </aside>
}
