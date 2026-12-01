import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { signOut } from '../lib/roles'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { contactLink } from '../lib/resellerContact'
import '../styles/reseller-catalog.css'

export function PortalHome() {
  const links = [['/catalogo','Ingresar al catálogo'],['/panel','Mis ventas y comisiones'],['/reventa','Cómo funciona la reventa'],['/materiales','Material de venta'],['/ayuda','Ayuda'],['/redes','Contactar con Camaraza']]
  return <section className="commercial-hub"><h1>Camaraza</h1><p>Accesos para revendedores y mayoristas</p>{links.map(([to,label])=><Link key={to} to={to}>{label}<ArrowUpRight size={18}/></Link>)}</section>
}

export function TradeCatalog({preview=false}) {
  const [rows,setRows] = useState([])
  const [quantities,setQuantities] = useState({})
  const [query,setQuery] = useState('')
  const [status,setStatus] = useState('Cargando productos…')
  const navigate = useNavigate()
  useEffect(()=>{let active=true
    supabase.rpc('trade_catalog').then(({data,error})=>{
      if (!active) return
      setRows(data || [])
      setStatus(error ? 'No se pudo cargar el catálogo.' : '')
    })
    return ()=>{active=false}
  },[])
  const filtered=rows.filter(p=>p.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const order = rows.filter(row => quantities[row.id] > 0)
  const orderLines = order.map(row => quantities[row.id] + ' × ' + row.name + ' · ' + formatGs(row.price * quantities[row.id]))
  const total = order.reduce((sum,row) => sum + row.price * quantities[row.id],0)
  const orderLink = contactLink(['Hola, quiero coordinar este retiro mayorista:',...orderLines,'Total: ' + formatGs(total)].join('\n'))
  return <section className="cz-catalog"><div className="cz-inner"><div className="cz-heading"><h1>Catálogo mayorista</h1>{preview ? <Link to="/admin/productos">Volver a Productos</Link> : <button onClick={async()=>{await signOut();navigate('/login')}}>Cerrar sesión</button>}</div>
    <p>Precios por unidad para retiro en el local.</p><label className="cz-search">Buscar <input value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {status ? <p role="status">{status}</p> : filtered.length ? <div className="cz-products">{filtered.map(p=>{

      return <article key={p.id} className="cz-card"><div className="cz-card-photo"><img alt="" loading="lazy" src={getDisplayImageUrl(p.main_image_url,{width:480,height:400,resize:'contain'})} onError={imageFallback}/></div><div className="cz-card-copy"><h2>{p.name}</h2><strong>{formatGs(p.price)}</strong><p>{p.available>0?'Disponible para retiro':'Consultá disponibilidad'}</p><label>Unidades para retiro<input type="number" min="0" max="9999" value={quantities[p.id] ?? ''} placeholder="0" onChange={event => {const quantity=Number(event.target.value); if(Number.isInteger(quantity) && quantity >= 0 && quantity <= 9999) setQuantities(previous=>({...previous,[p.id]:quantity}))}}/></label></div></article>
    })}</div> : <p>{query?'Sin coincidencias.':'Todavía no hay productos publicados para mayoristas.'}</p>}{order.length > 0 && <aside className="trade-order"><h2>Pedido para retiro</h2>{orderLines.map((line,i) => <p key={order[i].id}>{line}</p>)}<strong>Total {formatGs(total)}</strong>{!preview && orderLink && <a href={orderLink} target="_blank" rel="noreferrer">Consultar pedido por WhatsApp</a>}</aside>}</div></section>
}
