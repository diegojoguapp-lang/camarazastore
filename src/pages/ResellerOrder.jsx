import { startTransition, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, ArrowRight, Check, ClipboardCheck, Info, LayoutGrid, MessageCircle, Pencil, Plus, RotateCcw, Search, X
} from 'lucide-react'
import { getProducts } from '../lib/api'
import { catalogAvailability, resalePrices, selectCatalogProducts } from '../lib/resellerCatalog'
import { formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { clearOrderDraft, readOrderDraft, saveOrderDraft } from '../lib/orderDraft'
import { newOrder, orderAmounts, orderError, orderMessage, whatsappOrderLink } from '../lib/whatsappOrder'
import { OrderDelivery, OrderPayment, OrderProduct } from '../components/OrderFields'
import { OrderPreview, OrderSummary } from '../components/OrderPreview'
import '../styles/whatsapp-order.css'

const steps = ['Venta', 'Entrega', 'Pago', 'Revisar']
const fieldsByStep = [OrderProduct, OrderDelivery, OrderPayment]

function Steps({ step, reached, go }) {
  return <nav className="wo-steps" aria-label="Pasos de la venta">{steps.map((title, i) =>
    <button key={title} type="button" aria-current={step === i ? 'step' : undefined} disabled={i > reached}
      onClick={() => go(i)} className={i < step ? 'wo-complete' : ''}>
      <span>{i < step ? <Check size={15}/> : i + 1}</span>{title}
    </button>
  )}</nav>
}

function ProductPicker({ products, choose, close }) {
  const [query, setQuery] = useState('')
  const matches = selectCatalogProducts(products, { search: query })
  return <section className="wo-picker">
    <div className="wo-between"><h2>Elegí otro producto</h2>
      <button type="button" className="wo-link" onClick={close}><X size={17}/> Cancelar</button>
    </div>
    <label className="wo-input"><Search size={18}/>
      <input type="search" aria-label="Buscar producto" value={query} placeholder="Buscar por nombre o modelo" onChange={e => setQuery(e.target.value)}/>
    </label>
    {!matches.length && <p role="status">No encontramos productos con ese nombre.</p>}
    {matches.map(item => {
      const { suggested } = resalePrices(item)
      return <button type="button" key={item.id} onClick={() => choose(item)}>
        <img src={getDisplayImageUrl(item.main_image_url, { width: 120, height: 120, resize: 'contain' })}
          alt="" loading="lazy" onError={imageFallback} width="54" height="54"/>
        <span>{item.name}<small>{catalogAvailability(item).label}{suggested && ' · Sugerido ' + formatGs(suggested)}</small></span>
        <ArrowRight size={17}/>
      </button>
    })}
  </section>
}

function OrderForm({ account, products, product, own, catalogSearch, back }) {
  const navigate = useNavigate()
  const [order, setOrder] = useState(() => newOrder(product, own))
  const [draft, setDraft] = useState(() => readOrderDraft(account, product, order))
  const [step, setStep] = useState(0)
  const [reached, setReached] = useState(0)
  const [error, setError] = useState(null)
  const [picking, setPicking] = useState(false)
  const [finished, setFinished] = useState(false)
  const [saved, setSaved] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const delivery = useRef({})
  const amounts = orderAmounts(product, order)
  const message = orderMessage(product, order)
  const StepFields = fieldsByStep[step]

  useEffect(() => { window.scrollTo(0, 0) }, [step, picking, finished])
  useEffect(() => {
    if (!error) return
    const field = document.getElementById('wo-' + error.field)
    field?.focus({ preventScroll: true })
    field?.scrollIntoView({ block: 'center' })
  }, [error])

  function update(values) {
    if (values.route && values.route !== order.route) {
      const { address, fee, agency, from, until } = order
      delivery.current[order.route] = { address, fee, agency, from, until }
      const empty = { address: '', fee: product.delivery_included ? '0' : '', agency: '', from: '', until: '' }
      values = { ...values, ...(delivery.current[values.route] || empty) }
    }
    setError(null)
    setConfirmReset(false)
    setDraft(null)
    setOrder(previous => ({ ...previous, ...values }))
  }

  function chooseProduct(next) {
    if (next.id === product.id) return setPicking(false)
    const price = newOrder(next, next.own).price
    startTransition(() => {
      update({ price, qty: 1 })
      setPicking(false)
      navigate('/producto/' + next.slug + '/cargar-venta', { replace: true, state: { catalogSearch, own: next.own } })
    })
  }

  function startOver() {
    clearOrderDraft()
    setOrder(newOrder(product, own))
    setStep(0)
    setReached(0)
    setFinished(false)
    setDraft(null)
    setPicking(false)
    setConfirmReset(false)
    setError(null)
    delivery.current = {}
    window.scrollTo(0, 0)
  }

  function resume() {
    setOrder(draft)
    setDraft(null)
    const issue = orderError(product, draft)
    setError(issue)
    setStep(issue ? issue.step : 3)
    setReached(3)
  }

  function openWhatsApp() {
    window.open(whatsappOrderLink(message), '_blank', 'noopener,noreferrer')
  }

  function go(target) {
    const issue = target > step ? orderError(product, order, target - 1) : null
    setError(issue)
    setConfirmReset(false)
    if (issue) return setStep(issue.step)
    if (target === 4) {
      setSaved(saveOrderDraft(account, product, order))
      setFinished(true)
      openWhatsApp()
      return
    }
    setFinished(false)
    setPicking(false)
    setStep(target)
    setReached(Math.max(reached, target))
  }

  return <>
    <div className="wo-title wo-between">
      <div><h1>Cargar venta</h1><p>Coordiná la venta por WhatsApp.</p></div>
      <button type="button" className="wo-secondary" onClick={() => setConfirmReset(true)}><Plus size={17}/> Nueva venta</button>
    </div>
    {confirmReset ? <div className="wo-notice wo-between">
      <strong>¿Borrar los datos de este pedido y empezar de nuevo?</strong>
      <div><button type="button" className="wo-link" onClick={() => setConfirmReset(false)}>Cancelar</button>
        <button type="button" className="wo-secondary" onClick={startOver}>Borrar y empezar</button></div>
    </div> : draft && <div className="wo-notice wo-between">
      <span>Tenés un pedido guardado de este producto en esta pestaña.</span>
      <div><button type="button" className="wo-link" onClick={resume}><RotateCcw size={16}/> Retomar pedido</button>
        <button type="button" className="wo-link" onClick={startOver}>Borrar</button></div>
    </div>}
    <form className={'wo-layout' + (step === 3 ? ' wo-review' : '')} autoComplete="off" noValidate onSubmit={e => {
      e.preventDefault()
      if (!picking && !finished && step < 3) go(step + 1)
    }}>
      <div className="wo-panel">
        <div className="wo-content">
          {!finished && <Steps step={step} reached={reached} go={go}/>}
          {finished ? <section className="wo-finish" role="status">
            <ClipboardCheck size={40}/>
            <h2>Mensaje preparado</h2>
            <p>{saved ? 'Guardamos una copia en esta pestaña. ' : 'El mensaje está disponible mientras tengas esta página abierta. '}
              Tocá <strong>Enviar</strong> en WhatsApp para que Camaraza reciba el pedido.</p>
            <p>Si el chat no se abrió, podés volver a abrirlo o copiar el mensaje.</p>
          </section> : picking ? <ProductPicker products={products} choose={chooseProduct} close={() => setPicking(false)}/> :
            StepFields ? <StepFields {...(step === 0 ? { product, onPick: () => setPicking(true) } : {})}
              order={order} update={update} error={error} amounts={amounts}/> :
              <OrderSummary product={product} order={order} amounts={amounts} edit={go}/>}
          {!finished && step > 0 && <div className="wo-total wo-between">
            <span>Total del cliente</span><strong>{amounts.total == null ? 'Por completar' : formatGs(amounts.total)}</strong>
          </div>}
        </div>
        {!picking && <div className="wo-footer">
          {step === 3 && !finished && <p className="wo-info"><Info size={18}/>
            Se guardará una copia en esta pestaña. En WhatsApp, tocá Enviar para que Camaraza reciba el pedido.
          </p>}
          {finished ? <div className="wo-finished-actions">
            <button type="button" className="wo-primary" onClick={openWhatsApp}><MessageCircle size={20}/> Abrir WhatsApp</button>
            <button type="button" className="wo-secondary" onClick={() => go(3)}><Pencil size={16}/> Volver a editar</button>
            <Link className="wo-secondary" to={back}>Ir al catálogo</Link>
          </div> : <div className="wo-actions">
            {step > 0 && <button className="wo-secondary" type="button" aria-label="Volver al paso anterior" onClick={() => go(step - 1)}><ArrowLeft size={20}/><span>Atrás</span></button>}
            {step < 3 ? <button key="continue" type="submit" className="wo-primary">{['Elegir forma de entrega', 'Elegir método de pago', 'Revisar pedido'][step]}<ArrowRight size={20}/></button> :
              <button key="whatsapp" type="button" className="wo-primary" onClick={() => go(4)}><MessageCircle size={20}/> Guardar venta y enviar por WhatsApp</button>}
          </div>}
        </div>}
      </div>
      <OrderPreview message={message} canCopy={step === 3}/>
    </form>
  </>
}

export function ResellerOrder({ account }) {
  const { slug } = useParams()
  const { state } = useLocation()
  const [products, setProducts] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const catalogSearch = state?.catalogSearch || ''
  const back = { pathname: '/catalogo', search: catalogSearch }
  useEffect(() => {
    let active = true
    setFailed(false)
    getProducts().then(rows => { if (active) setProducts(rows) }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt])
  const product = products?.find(item => item.slug === slug)

  return <div className="wo">
    <header><div className="wo-wrap wo-between">
      <Link to="/" className="wo-brand">Camaraza<span>.</span><small>Reventa</small></Link>
      <Link to={back} className="wo-link"><LayoutGrid size={17}/> Catálogo</Link>
    </div></header>
    <main className="wo-wrap">
      {failed ? <div className="wo-notice" role="alert">No se pudo cargar el catálogo. <button type="button" className="wo-link" onClick={() => setAttempt(attempt + 1)}>Reintentar</button></div>
        : !products ? <p role="status">Cargando producto…</p>
          : !product ? <div className="wo-notice" role="alert">Este producto ya no está en el catálogo. <Link className="wo-link" to={back}>Elegir otro producto</Link></div>
            : <OrderForm account={account} products={products} product={product} own={state?.own} catalogSearch={catalogSearch} back={back}/>}
    </main>
  </div>
}
