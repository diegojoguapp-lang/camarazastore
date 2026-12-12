import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, Bookmark, Copy, Download, MessageCircle } from 'lucide-react'
import { getProductBySlug } from '../lib/api'
import { productFaqs, catalogAvailability, possibleProfit } from '../lib/resellerCatalog'
import { contactLink } from '../lib/resellerContact'
import { toggleSavedProduct, useSavedProducts } from '../lib/useSavedProducts'
import { copyToClipboard, formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'
import { GuaraniInput } from '../components/GuaraniInput'
import '../styles/reseller-catalog.css'
import '../styles/reseller-shop.css'

export function ProductDetail() {
  const { slug } = useParams()
  const location = useLocation()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [photo, setPhoto] = useState(0)
  const [notice, setNotice] = useState('')
  const [salePrice, setSalePrice] = useState('')
  const saved = useSavedProducts()
  const back = { pathname: '/catalogo', search: location.state?.catalogSearch || '' }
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
    setSalePrice('')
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
    <Link className="cz-back" to={back}><ArrowLeft size={15} aria-hidden="true" /> Volver al catálogo</Link>
    {loading ? <p role="status">Cargando producto…</p> : <div className="cz-empty">
      <h1>{failed ? 'No se pudo cargar la ficha' : 'Producto no encontrado'}</h1>
      {failed && <button className="cz-button" type="button" onClick={() => setAttempt(a => a + 1)}>Volver a intentar</button>}
    </div>}
  </div></div>

  const gallery = [...new Set([product.main_image_url, ...(data.images || []).map(image => image.image_url)].filter(Boolean))]
  const materialUrl = /^https?:\/\//i.test(product.drive_link?.trim()) ? product.drive_link.trim() : ''
  const description = product.long_description || product.short_description || ''
  const faqs = productFaqs(product)
  const details = [
    ['Envío', product.delivery_included ? 'Incluido' : (product.delivery_note || 'No incluido')],
    ['Plazo de entrega', product.delivery_time], ['Garantía', product.warranty], ['Devoluciones', product.return_policy]
  ].filter(([, value]) => value)
  const savedHere = saved.has(product.id)
  const stock = catalogAvailability(product)
  const profit = possibleProfit(product, salePrice || undefined)
  const invalidPrice = salePrice !== '' && profit == null
  const contact = contactLink('Hola, ¿me confirmás si hay stock de ' + product.name + (product.model ? ' (' + product.model + ')' : '') + '?')

  return <div className="cz-catalog cz-resale cz-detail"><div className="cz-inner">
    <Link className="cz-back" to={back}><ArrowLeft size={15} aria-hidden="true" /> Volver al catálogo</Link>
    <div className="cz-item">
      <header className="cz-item-heading">
        {product.category && <span className="cz-category">{product.category}</span>}
        <h1>{product.name}</h1>
        <div className="cz-meta">
          <span className={'cz-stock cz-stock-' + stock.state}>{stock.label}</span>
          <button className="cz-item-save" type="button" aria-pressed={savedHere} onClick={() => toggleSavedProduct(product.id)}>
            <Bookmark aria-hidden="true" size={17} fill={savedHere ? 'currentColor' : 'none'} /> {savedHere ? 'Guardado' : 'Guardar producto'}
          </button>
        </div>
      </header>
      <div className="cz-item-media">
        <div className="cz-main-photo">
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
        <div className="cz-earnings" id="ganancia" tabIndex="-1" aria-label="Posible ganancia">
          <p className="cz-profit" aria-live="polite" aria-atomic="true">
            <span>Posible ganancia <small>por unidad</small></span>
            <strong>{profit != null ? formatGs(profit) : invalidPrice ? 'Revisá tu precio' : 'A consultar'}</strong>
          </p>
          {product.wholesale_price != null && product.wholesale_price !== '' &&
            <details className="cz-calculator" open={location.hash === '#ganancia' || undefined} onToggle={e => { if (!e.currentTarget.open) setSalePrice('') }}>
              <summary>Calcular con mi precio</summary>
              <label htmlFor="cz-sale-price">Mi precio de venta (Gs.)</label>
              <GuaraniInput id="cz-sale-price" value={salePrice} onAmount={setSalePrice} aria-invalid={invalidPrice} aria-describedby={invalidPrice ? 'cz-price-error' : undefined} />
              {invalidPrice && <p id="cz-price-error">Ese importe queda por debajo del mínimo de reventa. Probá con un precio mayor.</p>}
            </details>}
        </div>
        <div className="cz-copy-actions">
          {materialUrl ? <a className="cz-button cz-download" href={materialUrl} target="_blank" rel="noreferrer"><Download size={17} /> Descargar imágenes y videos</a> :
            <span className="cz-missing">Este producto todavía no tiene material de descarga.</span>}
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
