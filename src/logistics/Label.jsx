import { createPortal } from 'react-dom'
import { useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Printer } from 'lucide-react'
import { code, cashDue, cityLabel, money, range } from './model'

// Narrow and wide elements for numeric Code 39 plus its start/stop character.
export function barcode(n) {
  const chars = [0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064, 0x094]
  let x = 12
  const bars = []
  for (const c of [10, ...String(n).padStart(6, '0').split('').map(Number), 10]) {
    for (let k = 8; k >= 0; k--) {
      const width = chars[c] & (1 << k) ? 3 : 1
      if (k % 2 === 0) bars.push(<rect key={x} x={x} width={width} height={28} />)
      x += width
    }
    x++
  }
  return (
    <svg viewBox={'0 0 ' + (x + 12) + ' 28'} width="100%" height="45" aria-label={code(n)}>
      {bars}
    </svg>
  )
}
function Ticket({ j, r }) {
  const cash = cashDue(j)
  return (
    <article>
      <b>Camaraza. · {code(j.number)}</b>
      <div>
        {r ? 'Ruta ' + r.code + ' · Parada ' + j.position : 'Sin ruta'} · {range(j)}
      </div>
      <h3>{j.name}</h3>
      <div>
        {j.district} {cityLabel(j.city)} · {j.phone}
      </div>
      {j.items.map((i) => (
        <div key={i.id}>
          {i.qty} × {i.name}
        </div>
      ))}
      <hr />
      {cash > 0 && (
        <>
          <b>Efectivo {money(cash)}</b>
          {j.tender && (
            <div>
              Paga {money(j.tender)} · Vuelto {money(j.tender - cash)}
            </div>
          )}
        </>
      )}
      {j.transfer > 0 && <div>Transferencia {money(j.transfer)} · Verificar en pantalla</div>}
      {barcode(j.number)}
      <center>{code(j.number)}</center>
    </article>
  )
}

export function Label({ j, r }) {
  const frame = useRef(null)
  const current = useRef(null)
  function print() {
    const doc = frame.current.contentDocument
    const css = doc.createElement('style')
    css.textContent =
      '@page{margin:3mm}body{margin:0;color:black;font:12pt/1.25 Arial}article{max-width:92mm;overflow-wrap:anywhere}h3{margin:3mm 0}svg{display:block;margin-top:3mm}'
    doc.head.replaceChildren(css)
    current.current?.unmount()
    const node = doc.createElement('div')
    doc.body.replaceChildren(node)
    const root = createRoot(node)
    current.current = root
    flushSync(() => root.render(<Ticket j={j} r={r} />))
    frame.current.contentWindow.print()
  }
  return (
    <details>
      <summary>Etiqueta del paquete</summary>
      <div className="lg-stack">
        <div className="lg-ticket">
          <Ticket j={j} r={r} />
        </div>
        <button onClick={print}>
          <Printer size={18} />
          Imprimir etiqueta
        </button>
        {createPortal(
          <iframe ref={frame} className="lg-printer" title="Impresión del paquete" />,
          document.body,
        )}
      </div>
    </details>
  )
}
