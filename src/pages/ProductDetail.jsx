import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, Bookmark, Copy, ChevronLeft, ChevronRight, MessageCircle, ShoppingBag } from 'lucide-react'
import { getProductBySlug } from '../lib/api'
import { productFaqs, catalogAvailability, resalePrices } from '../lib/resellerCatalog'
import { contactLink } from '../lib/resellerContact'
import { toggleSavedProduct, useSavedProducts } from '../lib/useSavedProducts'
import { copyToClipboard, formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import '../styles/reseller-catalog.css'
import '../styles/reseller-shop.css'

import { AddToShop } from './panel/PersonalStore'
import { PhotoDownload } from '../components/PhotoDownload'

export function ProductDetail({reseller=false}) {
  const [own, setOwn]=useState(null)
  const touch=useRef(null)
  const { slug } = useParams()
  const location = useLocation()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [photo, setPhoto] = useState(0)
  const [notice, setNotice] = useState('')
  const saved = useSavedProducts()
  const back = { pathname: ['/panel','/panel/ideas','/'].includes(location.state?.from) ? location.state.from : '/catalogo', search: location.state?.catalogSearch || '' }
  useEffect(() => {
    if (location.hash === '#ganancia' && !loading && data?.product) {
      const earnings = document.getElementById('ganancia')
      earnings?.focus({ preventScroll: true })
      earnings?.scrollIntoView({ block: 'center' })
    }
  }, [location.hash, loading, data])

  useEffect(() => {
    let active = true
    setLoading(true)
    setFailed(false)
    setPhoto(0)
    setOwn(null)
    window.scrollTo(0,0)
    setNotice('')
    getProductBySlug(slug).then(result => { if (active) setData(result) })
      .catch(() => { if (active) setFailed(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [slug, attempt])

  async function copy(text, message) {
    try { setNotice(await copyToClipboard(text) ? message : 'No se pudo copiar.') }
    catch { setNotice('No se pudo copiar. Podés seleccionar el texto y copiarlo manualmente.') }
  }

  const product = data?.product
  if (loading || failed || !product) return <div className="cz-catalog cz-resale"><div className="cz-inner">
    <Link className="cz-back" to={back}><ArrowLeft size={15} aria-hidden="true" /> {back.pathname === '/catalogo'?'Volver al catálogo':'Volver'}</Link>
    {loading ? <p role="status">Cargando producto…</p> : <div className="cz-empty">
      <h1>{failed ? 'No se pudo cargar la ficha' : 'Producto no encontrado'}</h1>
      {failed && <button className="cz-button" type="button" onClick={() => setAttempt(a => a + 1)}>Volver a intentar</button>}
    </div>}
  </div></div>

  const gallery = [...new Set([product.main_image_url, ...(data.images || []).map(image => image.image_url)].filter(Boolean))]
  const advance=step=>setPhoto(i=>(i+step+gallery.length)%gallery.length)
  function swipe(e) {
    if(!touch.current || gallery.length<2)return
    const dx=e.changedTouches[0].clientX-touch.current.clientX
    const dy=e.changedTouches[0].clientY-touch.current.clientY
    if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy))advance(dx<0?1:-1)
    touch.current=null
  }
  const materialUrl = /^https?:\/\//i.test(product.drive_link?.trim()) ? product.drive_link.trim() : ''
  const description = product.long_description || product.short_description || ''
  const faqs = productFaqs(product)
  const details = [
    ['Envío', product.delivery_included ? 'Incluido' : (product.delivery_note || 'No incluido')],
    ['Plazo de entrega', product.delivery_time], ['Garantía', product.warranty], ['Devoluciones', product.return_policy]
  ].filter(([, value]) => value)
  const savedHere = saved.has(product.id)
  const stock = catalogAvailability(product)
  const { base, suggested, profit } = resalePrices(product)
  const clientAmount=own || suggested
  const contact = contactLink('Hola, ¿me confirmás si hay stock de ' + product.name + (product.model ? ' (' + product.model + ')' : '') + '?')

  return <div className="cz-catalog cz-resale cz-detail"><div className="cz-inner">
    <div className="cz-detail-bar">
      <Link className="cz-back" to={back}><ArrowLeft size={18} aria-hidden="true" /> {back.pathname === '/catalogo'?'Volver al catálogo':'Volver'}</Link>
      <button className="cz-item-save" type="button" aria-pressed={savedHere} onClick={() => toggleSavedProduct(product.id)}>
        <Bookmark aria-hidden="true" size={18} fill={savedHere ? 'currentColor' : 'none'} /> {savedHere ? 'Guardado' : 'Guardar'}
      </button>
    </div>
    <div className="cz-item">
      <header className="cz-item-heading">
        {product.category && <span className="cz-category">{product.category}</span>}
        <h1>{product.name}</h1>
        <div className="cz-meta">
          <span className={'cz-stock cz-stock-' + stock.state}>{stock.label}</span>
        </div>
      </header>
      <div className="cz-item-media">
        <div className="cz-main-photo" onTouchStart={e=>{touch.current=e.touches[0]}} onTouchEnd={swipe}>
          {gallery.length>1 && <>
            <button type="button" className="rs-arrow prev" aria-label="Foto anterior" onClick={()=>advance(-1)}><ChevronLeft/></button>
            <button type="button" className="rs-arrow next" aria-label="Foto siguiente" onClick={()=>advance(1)}><ChevronRight/></button>
            <small aria-live="polite">{photo+1} de {gallery.length}</small>
          </>}
          <img src={getDisplayImageUrl(gallery[photo], { width: 1000, height: 900, resize: 'contain' })}
            alt={product.name + (gallery.length > 1 ? ', foto ' + (photo + 1) + ' de ' + gallery.length : '')}
            width="1000" height="900" decoding="async" fetchpriority="high" onError={imageFallback} />
        </div>
        {gallery.length > 1 && <div className="cz-thumbs" role="group" aria-label="Fotos del producto">
          {gallery.map((url, index) => <button type="button" key={url} onClick={() => setPhoto(index)}
            aria-pressed={photo === index} aria-label={'Mostrar foto ' + (index + 1)}>
            <img src={getDisplayImageUrl(url, { width: 140, height: 140, resize: 'contain' })} alt="" width="70" height="70"
              loading="lazy" decoding="async" onError={imageFallback} />
          </button>)}
        </div>}
      </div>
      <div className="cz-item-info">
        <dl className="cz-earnings" id="ganancia" tabIndex="-1" aria-label="Precios y ganancia por unidad">
          <div>
            <dt>Precio base</dt>
            <dd>{base == null ? 'A consultar' : formatGs(base)}</dd>
            {base != null && <dd className="cz-base-help">Sumale lo que querés ganar por unidad.</dd>}
          </div>
          <div>
            <dt>Precio sugerido</dt>
            <dd>{suggested == null ? 'A consultar' : formatGs(suggested)}</dd>
          </div>
          <div className="cz-profit">
            <dt>Posible ganancia</dt>
            <dd>{profit == null ? 'A consultar' : formatGs(profit)}</dd>
          </div>
        </dl>
        <Link className="cz-load-order" to={'/producto/' + slug + '/cargar-venta'}
          state={{ catalogSearch: back.pathname === '/catalogo' ? back.search : '', own }}>
          <ShoppingBag size={19} aria-hidden="true" /> Cargar venta
        </Link>
        <PhotoDownload key={slug+photo} gallery={gallery} photo={photo} name={product.name}/>
        {own != null && own !== suggested && <p>Tu precio al cliente · <strong>{formatGs(own)}</strong></p>}
        {clientAmount != null && <button className="cz-button cz-copy-price" type="button"
          onClick={() => copy(product.name + ' · ' + formatGs(clientAmount), 'Nombre y precio copiados.')}>
          <Copy size={18} aria-hidden="true" /> Copiar precio para el cliente
        </button>}
        {reseller && <AddToShop key={product.id} product={product} base={base} suggested={suggested} onPrice={setOwn}/>}
        <div className="cz-copy-actions">
          {materialUrl && <a className="cz-button cz-secondary" href={materialUrl} target="_blank" rel="noreferrer">Más material en Drive</a>}
          {contact && <a className="cz-button cz-secondary" href={contact} target="_blank" rel="noreferrer"><MessageCircle size={18} aria-hidden="true" /> Consultar por WhatsApp</a>}
          <button className="cz-button cz-secondary" type="button" onClick={() => copy(product.name, 'Título copiado.')}><Copy size={15} /> Copiar título</button>
          {description && <button className="cz-button cz-secondary" type="button" onClick={() => copy(description, 'Descripción copiada.')}><Copy size={15} /> Copiar descripción</button>}
        </div>
      </div>
    </div>
    <div className="cz-info-columns">
      {description && <section><h2>Descripción</h2><div className="cz-description">
        {description.trim().split(/\r?\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </div></section>}
      <section><h2>Entrega y condiciones</h2>
        <dl className="cz-specs">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </section>
    </div>
    {faqs.length > 0 && <section className="cz-faqs"><h2>Preguntas frecuentes</h2>
      {faqs.map((faq, index) => <details key={index}><summary>{faq.question}</summary>
        <p>{faq.answer}</p><button className="cz-button cz-secondary" type="button" onClick={() => copy(faq.answer, 'Respuesta copiada.')}><Copy size={15} /> Copiar respuesta</button>
      </details>)}
    </section>}
    <div className={notice ? 'cz-notice' : ''} role="status">{notice &&
      <><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso">×</button></>}
    </div>
  </div></div>
}
