import { PortalLinks } from '../CommercialPortal'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowUp, Banknote, Bookmark, BookOpen, CheckCircle2, ChevronRight, CircleHelp, CirclePlay, Download, Gift, GraduationCap, Landmark, LogOut, MessageCircle, Phone, ReceiptText, Store, Tag, TrendingUp, UserRound, Wallet } from 'lucide-react'
import { SellerShell, Load, Row } from '../../components/SellerShell'
import { ProductCard } from '../../components/ProductCard'
import { signOut } from '../../lib/roles'
import { useSavedProducts } from '../../lib/useSavedProducts'
import { seller, useResource } from '../../lib/storefront'
import { getMyGoals } from '../../lib/resellerExperienceApi'
import { getHelpVideos, getProductBySlug } from '../../lib/api'
import { formatGs, copyToClipboard } from '../../lib/utils'
import { contactLink } from '../../lib/resellerContact'
import { resalePrices } from '../../lib/resellerCatalog'
import { giftMatch } from '../../lib/catalogSearch'
import { answer, clientPrice, digits, moneyInput, recommendations, topics } from '../../lib/sellerTools'
import '../../styles/reseller-catalog.css'
import '../../styles/reseller-shop.css'

function date(value,long=false) {
  return new Date(value+'T12:00:00').toLocaleDateString('es-PY',{day:'numeric',month:long?'long':'short',...(long?{weekday:'long'}:{})})
}
const weekData = async () => {
  const [week,goals]=await Promise.all([seller('week'),getMyGoals()])
  const target=Number(goals.weekly_commission_goal)
  return {...week,target,missing:Math.max(0,target-week.confirmed),pct:target?Math.min(100,Math.floor(100*week.confirmed/target)):0}
}
function Goal({week:w}) {
  return <>
    <div className="rs-heading"><span>{w.target?'Meta de '+formatGs(w.target):'Definir meta semanal'}</span><b>{w.pct}%</b></div>
    <progress value={w.pct} max="100"/>
    <div className="rs-heading"><small>{w.missing?'Faltan '+formatGs(w.missing):w.target?'¡Meta alcanzada!':'Sin meta'}</small><small>{date(w.start)} al {date(w.end)}</small></div>
  </>
}

function Cards({items}) {
  const saved=useSavedProducts()
  return <div className="cz-public rs-deck"><div className="cz-resale"><div className="cz-products">
    {items.map((p,i)=><ProductCard key={p.id} product={p} saved={saved.has(p.id)} priority={i<2}/>)}
  </div></div></div>
}

async function discover() {
  const items=await seller('discover')
  if(items.some(p=>p.gift))return items
  return items.map(p=>({...p,autoGift:true,gift:['peques','ella','el'].some(group=>giftMatch(p,group))}))
}

function Ideas({compact=false}) {
  const resource=useResource(discover)
  const [params,change]=useSearchParams()
  const topic=Object.hasOwn(topics,params.get('grupo')) ? params.get('grupo') : 'top'
  const budget=digits(params.get('hasta'))
  useEffect(()=>{
    if(!resource.data)return
    try {
      const key='catalogScroll:'+location.pathname+location.search
      const y=sessionStorage.getItem(key)
      if(y){window.scrollTo(0,Number(y));sessionStorage.removeItem(key)}
    }catch { /* memoria */ }
  },[resource.data])
  return <>
    <div className="rs-heading">{compact?<h2>¿Qué vendo hoy?</h2>:<h1>¿Qué vendo hoy?</h1>}
      {compact && <Link to="/panel/ideas">Ver todo <ChevronRight size={16}/></Link>}</div>
    {!compact && <div className="rs-options">{Object.entries(topics).map(([key,title])=><button key={key} aria-pressed={topic===key} onClick={()=>change({grupo:key},{replace:true})}>{title}</button>)}</div>}
    {topic==='gift'&&<label>Presupuesto en Gs.<input inputMode="numeric" value={moneyInput(budget)} onChange={e=>change({grupo:topic,hasta:String(digits(e.target.value))},{replace:true})}/></label>}
    <Load resource={resource}>{rows=>{
      const choices=recommendations(rows,topic,budget)
      const fallback=!choices.length && ['top','trend'].includes(topic)
      const items=fallback ? recommendations(rows,'new') : choices
      return <>
        {topic==='gift' && rows[0]?.autoGift && <p>Ideas del catálogo de Camaraza Store</p>}
        {fallback?<p>Productos disponibles · Todavía faltan ventas para comparar.</p>:topic==='top'?<p>Los más vendidos de los últimos 7 días</p>:null}
        {items.length ? <Cards items={compact?items.slice(0,2):items}/> : <p>No hay productos disponibles con este filtro.</p>}
      </>
    }}</Load>
  </>
}

export function SellerHome() {
  const summary=useResource(seller,'summary')
  const week=useResource(weekData)
  const current=summary.data?.lessons.find(x=>!x.done)
  return <SellerShell><div className="rs-page rs-home">
    <h1>Hola{summary.data?.name?', '+summary.data.name.trim().split(' ')[0]:''}</h1>
    <Link className="rs-btn cz-start" to="/panel/pedidos/nuevo">+ Cargar venta</Link>
    {summary.data?.requests>0 && <Link className="rs-notice" to="/panel/ventas">Por confirmar en tu tienda · {summary.data.requests} →</Link>}
    <Load resource={week}>{w=><Link to="/panel/ganancias" className="rs-hero">
      <div className="rs-heading"><span>Ganancia confirmada</span><b>Ver detalle <ChevronRight size={16}/></b></div>
      <strong>{formatGs(w.confirmed)}</strong>
      <Goal week={w}/>
    </Link>}</Load>
    <div className="cz-shortcuts"><PortalLinks profile={{role:"reseller"}}/></div>
    <Ideas compact/>
    <div className="rs-list"><Row title="Academia Camaraza" hint={current?'Continuar la última lección':'Aprendé a hacer tu primera venta'} icon={GraduationCap} to={'/panel/academia'+(current?'?clase='+encodeURIComponent(current.id):'')}/></div>
  </div></SellerShell>
}

function Earnings() {
  const week=useResource(weekData)
  const products=useResource(seller,'discover')
  return <Load resource={week}>{w=>{
    const b=w.balances
    const idea=w.missing>0 && recommendations(products.data || [],'gain').find(p=>p.track_inventory!==false && p.available_stock_quantity*resalePrices(p).profit>=w.missing)
    return <>
      <h1>Mis ganancias</h1>
      <p>Semana del {date(w.start)} al {date(w.end)} de {w.end.slice(0,4)}</p>
      <div className="rs-list rs-totals">
        <div>Confirmadas esta semana<b>{formatGs(w.confirmed)}</b></div>
        <div>Pendientes de entrega<b>{formatGs(b.estimated)}</b></div>
        {b.pending_adjustments!==0 && <div>Ajustes pendientes<b>{formatGs(b.pending_adjustments)}</b></div>}
        <div>En liquidación<b>{formatGs(b.liquidating)}</b></div>
        <div>Por pagar en total<b>{formatGs(b.available+b.liquidating)}</b></div>
      </div>
      <p>El total incluye semanas anteriores y ajustes. El pago de esta semana corresponde al {date(w.due,true)}.</p>
      <div className="rs-list"><Row icon={ReceiptText} title="Historial de pagos" hint="Ver comprobantes" to="/panel/pagos"/></div>
      <div className="rs-heading"><h2>Meta semanal</h2><Link to="/panel/progreso?seccion=objetivos">Cambiar meta</Link></div>
      <Goal week={w}/>
      {idea && <div className="rs-list"><Row photo={idea.main_image_url} title={idea.name} hint={'Estimación al precio sugerido · '+Math.ceil(w.missing/resalePrices(idea).profit)+' unidad(es) para llegar'} to={'/producto/'+idea.slug}/></div>}
      <h2>Comisiones confirmadas</h2>
      {w.lines.length?<div className="rs-list">{w.lines.map((l,i)=><Row key={i} title={l.name} photo={l.photo} hint={date(l.date)+' · '+l.qty+' × '+formatGs(l.per)} amount={formatGs(l.total)} to={'/panel/ventas/'+l.sale}/>)}</div>:<p>Esta semana todavía no hay ventas entregadas y cobradas.</p>}
    </>
  }}</Load>
}

function Account() {
  const summary=useResource(seller,'summary')
  const saved=useSavedProducts()
  const navigate=useNavigate()
  return <>
    <h1>Mi cuenta</h1>
    <Load resource={summary}>{me=><div className="rs-identity"><b>{me.name?.slice(0,1)}</b><div><strong>{me.name}</strong><small>{me.store || 'Reventa Camaraza'}</small></div></div>}</Load>
    <div className="rs-list">
      <Row title="Mis ganancias" hint="Comisiones, pagos y meta" icon={Wallet} to="/panel/ganancias"/>
      <Row title="Guardados" hint={saved.size+' productos'} icon={Bookmark} to="/catalogo?guardados=1"/>
      <Row title="Precio mayorista" icon={Tag} to="/precio-mayorista"/>
    </div>
    <h2>Aprender y consultar</h2>
    <div className="rs-list">
      <Row title="Academia Camaraza" icon={GraduationCap} to="/panel/academia"/>
      <Row title="Asistente de ventas" hint="Ayuda para responder a un cliente" icon={MessageCircle} to="/panel/asistente"/>
      <Row title="Cómo funciona" icon={CircleHelp} to="/reventa"/>
      <Row title="Material para publicar" icon={Download} to="/materiales"/>
      <Row title="Videos de ayuda" icon={CirclePlay} to="/ayuda"/>
      <Row title="Reglas de reventa" icon={BookOpen} to="/reglas"/>
      <Row title="Redes y contacto" icon={Phone} to="/redes"/>
    </div>
    <h2>Mi actividad</h2>
    <div className="rs-list">
      <Row title="Pedidos de hoy" icon={Store} to="/panel/hoy"/>
      <Row title="Mi progreso" icon={TrendingUp} to="/panel/progreso"/>
      <Row title="Historial de pagos" icon={Banknote} to="/panel/pagos"/>
      <Row title="Cuenta bancaria" icon={Landmark} to="/panel/cuenta-bancaria"/>
      <Row title="Mis datos" icon={UserRound} to="/panel/perfil"/>
      <Row title="Cerrar sesión" icon={LogOut} onClick={async()=>{await signOut();navigate('/login',{replace:true})}}/>
    </div>
  </>
}

const lessons=[
  ['venta','Tu primera venta','Elegí un producto disponible, descargá una foto y copiá el precio para tu cliente. Tu ganancia por unidad es la diferencia entre lo que cobrás por el producto y su base.','Elegir un producto','/catalogo'],
  ['tienda','Prepará tu tienda','Agregá productos desde sus fichas. Completá tu nombre comercial y WhatsApp, revisá cómo se ve tu tienda y confirmá la publicación. Compartí tu enlace con tus clientes.','Preparar mi tienda','/panel/tienda'],
  ['consulta','Cómo atender una consulta','Preguntá qué necesita el cliente y cuánto quiere gastar. Compará dos opciones. Confirmá disponibilidad antes de prometer una entrega.','Probar el asistente','/panel/asistente'],
  ['cobro','Cómo se paga tu comisión','En Ventas, abrí la solicitud y verificá los datos con el cliente antes de reservar. La comisión se confirma con la entrega y el cobro. La semana cierra el domingo y se paga el lunes, o el martes si el lunes es feriado.','Ver mis ganancias','/panel/ganancias']
]
async function course(){
  const [summary,videos]=await Promise.all([seller('summary'),getHelpVideos()])
  return {summary,lessons:[...lessons,...videos.filter(v=>/^https?:\/\//.test(v.video_url)).map(v=>[v.id,v.title,'','Abrir catálogo','/catalogo',v.video_url])]}
}
function Academy(){
  const resource=useResource(course)
  const [params,change]=useSearchParams()
  const id=params.get('clase')
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  async function visit(lesson,finished=false){
    if(busy)return
    wait(true)
    fail('')
    try{
      const summary=await seller('lesson',{lesson,finished})
      resource.replace({...resource.data,summary})
      change(finished?{}:{clase:lesson})
    }catch(e){fail(e.message)}
    finally{wait(false)}
  }
  return <>
    <h1>Academia Camaraza</h1><p>Lecciones cortas para vender desde tu celular.</p>
    <Load resource={resource}>{({summary,lessons})=>{
      const completed=lesson=>summary.lessons.some(l=>l.id===lesson&&l.done)
      const count=lessons.filter(([key])=>completed(key)).length
      const current=lessons.find(([key])=>key===id)
      return <>
        <div className="rs-heading"><strong>Tu avance</strong><span>{count} de {lessons.length}</span></div>
        <progress value={count} max={lessons.length}/>
        {current ? <div className="rs-box rs-form">
          <button onClick={()=>change({})}>← Todas las lecciones</button>
          <h2>{current[1]}</h2>
          {current[5]?<a className="rs-btn light" href={current[5]} target="_blank" rel="noreferrer"><CirclePlay/> Ver video</a>:<p>{current[2]}</p>}
          {!completed(id) && <button disabled={busy} className="rs-btn" onClick={()=>visit(id,true)}>Marcar como completada</button>}
          <Link className="rs-btn light" to={current[4]}>{current[3]}</Link>
        </div>:<>
          <h2>Primeros pasos</h2>
          <div className="rs-list">{lessons.map(([key,title,,,,video])=><Row key={key} icon={completed(key)?CheckCircle2:CirclePlay} title={title}
            hint={completed(key)?'Completada':video?'Video de ayuda':'Guía breve'} onClick={()=>visit(key)}/>)}</div>
        </>}
      </>
    }}</Load>
    {error && <p role="alert">{error}</p>}
  </>
}

function Assistant() {
  const products=useResource(discover)
  const [query,set]=useState('')
  const [result,show]=useState(null)
  const [info,say]=useState('')
  const [busy,wait]=useState(false)
  const whatsapp=contactLink('Hola, necesito confirmar una consulta sobre un producto.')
  async function ask(value) {
    if(busy)return
    set(value)
    say('')
    const response=answer(value,products.data || [],formatGs)
    if(response.condition){
      wait(true)
      try {
        const {product:p}=await getProductBySlug(response.items[0].slug)
        const q=response.condition
        const detail=q.includes('garantia') ? p.warranty : q.includes('devolucion') ? p.return_policy :
          [p.delivery_included?'Envío incluido':p.delivery_note || 'Envío aparte',p.delivery_time].filter(Boolean).join(' · ')
        if(detail)response.message=p.name+' · '+detail
      }catch { /* Mostrar la alternativa de contacto. */ }
      if(!response.message)response.hint='Falta confirmar ese dato con Camaraza.'
      wait(false)
    }
    show(response)
  }
  return <>
    <h1>Asistente de ventas</h1>
    <p>¿En qué te ayudo?</p>
    <Load resource={products}>{()=> <>
      <div className="rs-list">
        <Row icon={Wallet} title="Buscar por presupuesto" onClick={()=>ask('Hasta 150.000')}/>
        <Row icon={Gift} title="Elegir un regalo" onClick={()=>ask('Regalo')}/>
        <Row icon={MessageCircle} title="Me dijeron que es caro" onClick={()=>ask('Me dijeron que es caro')}/>
      </div>
      <form onSubmit={e=>{e.preventDefault();ask(query)}}>
        <label>Tu consulta<span className="rs-query">
          <input value={query} required maxLength={160} placeholder="Ej. Un regalo por 150.000" onChange={e=>set(e.target.value)}/>
          <button disabled={busy} className="rs-btn" aria-label="Consultar"><ArrowUp/></button>
        </span></label>
      </form>
      {busy?<p role="status">Consultando el producto…</p>:result && <div className="rs-box rs-answer" aria-live="polite">
        {result.hint && <b>{result.hint}</b>}
        {result.items?.map(p=><Row key={p.id} title={p.name} hint="Precio para el cliente" photo={p.main_image_url} amount={formatGs(clientPrice(p))} to={'/producto/'+p.slug}/>)}
        {result.message && <><p>{result.message}</p>
          <button className="rs-btn light" onClick={async()=>say(await copyToClipboard(result.message).catch(()=>false)?'Respuesta copiada.':'Seleccioná el texto para copiarlo.')}>Copiar respuesta</button></>}
        {info && <small>{info}</small>}
      </div>}
      <p>Revisá la respuesta antes de enviarla. Podés consultar por precio, comparar productos o preguntar por el envío y la garantía.</p>
      {whatsapp && <a href={whatsapp} rel="noreferrer" target="_blank">Consultar con Camaraza</a>}
    </>}</Load>
  </>
}
export function SellerTools({tool}) {
  const View={asistente:Assistant,academia:Academy,cuenta:Account,ganancias:Earnings,ideas:Ideas}[tool]
  return <SellerShell><div className="rs-page"><View/></div></SellerShell>
}
