import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BillingButton } from '../components/Billing'
import { ChevronRight, Printer, ReceiptText, Search, X } from 'lucide-react'
import { saleCode } from '../lib/businessOperations'
import { formatDateTimePy } from '../lib/dateUtils'
import { formatGs } from '../lib/utils'
import { supabase } from '../lib/supabase'
import './registerReceipt.css'

const amounts = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 2 })
const zone = { timeZone: 'America/Asuncion' }
const datePy = new Intl.DateTimeFormat('es-PY', { ...zone, day:'2-digit', month:'2-digit', year:'numeric' })
const timePy = new Intl.DateTimeFormat('es-PY', { ...zone, hour:'2-digit', minute:'2-digit', hourCycle:'h23' })

function Pair({ label, value, className = '' }) {
  return <div className={'ticket-row ' + className}><span>{label}</span><span>{value}</span></div>
}

export function Receipt({ ticket }) {
  const date = new Date(ticket.at)
  const clientCode = ticket.client_code || ({ counter:'MI', web:'MI', wholesale:'MA' })[ticket.channel]
  const units = ticket.lines.reduce((sum,line)=>sum + Number(line.qty),0)
  return <article className="pos-ticket" aria-label="Comprobante de venta">
    <div className="ticket-brand">CAMARAZA STORE</div>
    <div className="ticket-title">Comprobante de venta</div>
    <div className="ticket-meta">
      <Pair label={'Ticket N.º ' + ticket.number} value={datePy.format(date) + '  ' + timePy.format(date)}/>
      <Pair label={'Caja: ' + (ticket.register || 'Mostrador')} value={clientCode && 'Cliente: ' + clientCode}/>
      {ticket.channel === 'pickup' && <Pair label="Retiro en local" value={saleCode({sale_number:ticket.number})}/>}
    </div>
    <div className="ticket-columns ticket-head"><span>Cant.</span><span>Unitario (Gs.)</span><span>Importe (Gs.)</span></div>
    {ticket.lines.map((line,index)=>
      <div key={index} className="ticket-item">
        <div className="ticket-name">{line.name.trim()}</div>
        <div className="ticket-columns">
          <span>{line.qty}</span>
          <span>{line.price == null ? '—' : amounts.format(line.price)}</span>
          <span>{amounts.format(line.subtotal)}</span>
        </div>
      </div>)}
    <div className="ticket-summary">
      <Pair label="Unidades" value={units}/>
      {ticket.delivery > 0 && <Pair label="Envío" value={formatGs(ticket.delivery)}/>}
      <Pair className={'ticket-total' + (ticket.total >= 10000000000 ? ' ticket-large' : '')} label="TOTAL" value={formatGs(ticket.total)}/>
      {ticket.bank > 0 && <Pair label="Transferencia" value={formatGs(ticket.bank)}/>}
      {ticket.cash > 0 && <>
        {ticket.bank > 0 && <Pair label="Efectivo aplicado" value={formatGs(ticket.cash)}/>}
        <Pair label="Efectivo recibido" value={formatGs(ticket.tender)}/>
        <Pair className="ticket-change" label="Vuelto" value={formatGs(ticket.change)}/>
      </>}
      <div className="ticket-end">¡Gracias por tu compra!<br/>camarazastore.com</div>
    </div>
  </article>
}

export function TransferSlip({ ticket }) {
  const slip = ticket.transfer_slip
  if (!slip) return null
  return <article className="pos-ticket transfer-slip">
    <div className="ticket-title">Control de transferencia</div>
    <Pair label={'Ticket N.º ' + ticket.number} value={datePy.format(new Date(slip.at))}/>
    <Pair className="ticket-transfer" label="Transferencia" value={formatGs(slip.amount)}/>
    <Pair label="Banco" value={slip.bank}/>
    <Pair label="Hora recibida" value={timePy.format(new Date(slip.at))}/>
    <Pair label="Titular" value={slip.payer}/>
    {slip.reference && <Pair label="Referencia" value={slip.reference}/>}
    <div className="transfer-sign">Firma de quien confirmó la recepción</div>
  </article>
}

function Paper({ticket}) {
  return <><Receipt ticket={ticket}/><TransferSlip ticket={ticket}/></>
}

export function PrintableReceipt({ ticket, preview = true }) {
  return <>
    {preview && <div className="ticket-preview"><Paper ticket={ticket}/></div>}
    {createPortal(<div className="pos-paper" aria-hidden="true"><Paper ticket={ticket}/></div>,document.body)}
  </>
}

function TicketDialog({ close, latest }) {
  const dialog = useRef(null)
  const [number,setNumber] = useState('')
  const [ticket,setTicket] = useState(null)
  const [rows,setRows] = useState([])
  const [loading,setLoading] = useState(true)
  const [notice,setNotice] = useState('')
  const [search,setSearch] = useState({number:null})

  useEffect(()=>{
    const node = dialog.current
    node.showModal()
    return () => node.close()
  },[])

  useEffect(()=>{
    let active = true
    setLoading(true)
    setNotice('')
    setRows([])
    setTicket(null)
    async function load() {
      try {
        const {data,error} = await supabase.rpc('pos_receipts',{p_number:search.number})
        if (error) throw error
        if (!active) return
        if (!data?.length) setNotice(latest ? 'Todavía no emitiste ningún ticket.' : 'No encontramos tickets para esta búsqueda.')
        else if (latest || search.number) setTicket(data[0])
        else setRows(data)
      } catch {
        if (active) setNotice('No se pudieron consultar los tickets. Volvé a intentar.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {active=false}
  },[latest,search])

  return <dialog ref={dialog} className="register-tickets" aria-labelledby="ticket-dialog-title"
    onCancel={close} onClick={event=>{if (event.target===dialog.current) close()}}>
    <div className="ticket-window">
      <div className="ticket-toolbar">
        <h2 id="ticket-dialog-title">{latest ? 'Último ticket' : 'Buscar tickets'}</h2>
        <button type="button" aria-label="Cerrar tickets" onClick={close}><X size={20}/></button>
      </div>
      {!latest && <form className="pos-ticket-search" onSubmit={event=>{
        event.preventDefault()
        setSearch({number:number ? Number(number) : null})
      }}>
        <input aria-label="Número de ticket" placeholder="N.º de ticket" type="number" min="1" value={number} onChange={e=>setNumber(e.target.value)}/>
        <button disabled={loading}>{number ? 'Buscar ticket' : 'Tickets recientes'}</button>
      </form>}
      <div className="ticket-scroll">
        {loading && <p role="status">Buscando tickets…</p>}
        {notice && <p role="status">{notice}</p>}
        {ticket ? <div className="pos-print"><PrintableReceipt ticket={ticket}/></div> :
          rows.map(row=><button key={row.number} type="button" className="ticket-result" onClick={()=>setTicket(row)}>
            <span>Ticket N.º {row.number}<small>{formatDateTimePy(row.at)}</small></span>
            <strong>{formatGs(row.total)}</strong><ChevronRight size={17}/>
          </button>)}
      </div>
      {ticket && <div className="pos-ticket-actions">
        <BillingButton number={ticket.number} label="Factura de prueba"/>
        {!latest && rows.length>0 && <button type="button" onClick={()=>setTicket(null)}>Volver</button>}
        <button type="button" className="primary-button" onClick={()=>window.print()}><Printer size={17}/>Imprimir este ticket</button>
      </div>}
    </div>
  </dialog>
}

export function TicketTools({ payment, disabled }) {
  const [mode,setMode] = useState('')
  return <>
    <div className="ticket-tools">
      <button type="button" className="ticket-latest" disabled={disabled} onClick={()=>setMode('latest')}><ReceiptText size={17}/>Ver último ticket</button>
      <button type="button" disabled={disabled} onClick={()=>setMode('history')}><Search size={17}/>Buscar tickets</button>
    </div>
    {mode && <TicketDialog latest={mode==='latest'} close={()=>setMode('')}/>}
    {payment && <div className="register-paid" role="status">
      <div><strong>Venta cobrada · {formatGs(payment.total)}</strong>
        <span>Ticket N.º {payment.number}{payment.cash > 0 ? ' · Vuelto ' + formatGs(payment.change) : ' · Transferencia'}</span>
      </div>
      {!mode && <PrintableReceipt ticket={payment} preview={false}/>}
      <BillingButton number={payment.number} label="Factura de prueba" disabled={disabled}/>
      <button type="button" className="primary-button" onClick={()=>window.print()}><Printer size={17}/>Imprimir ticket</button>
    </div>}
  </>
}
