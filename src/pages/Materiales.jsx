import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Copy } from 'lucide-react'
import { getProducts } from '../lib/api'
import { useSavedProducts } from '../lib/useSavedProducts'
import { copyToClipboard, formatGs, getDisplayImageUrl, imageFallback } from '../lib/utils'

export function Materiales() {
  const saved = useSavedProducts()
  const hasSaved = saved.size > 0
  const [products, setProducts] = useState(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [feedback, setFeedback] = useState('')
  const [manualText, setManualText] = useState('')
  useEffect(() => {
    if (!hasSaved) return
    let active = true
    setError(false)
    setProducts(null)
    getProducts().then(rows => { if (active) setProducts(rows) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [hasSaved, attempt])

  const visible = (products || []).filter(product => saved.has(product.id))
  async function copyPost(product) {
    const price = Number(product.suggested_price)
    const text = [product.name, price > 0 ? `Precio: ${formatGs(price)}` : '', 'Consultá disponibilidad.'].filter(Boolean).join('\n')
    setManualText('')
    try {
      if (await copyToClipboard(text)) {
        setFeedback(`Texto copiado para ${product.name}.`)
        return
      }
    } catch { /* The draft remains available for manual copying. */ }
    setManualText(text)
    setFeedback('Seleccioná el texto y copialo para tu publicación.')
  }

  return (
    <article className="cz-wrap cz-rules cz-materials">
      <h1>Material para publicar</h1>
      <p>Copiá el nombre y el precio sugerido de tus guardados. Abrí la ficha para buscar las fotos y los videos de cada producto.</p>
      {error && hasSaved ? <div role="alert">No se pudieron cargar los productos. <button type="button" onClick={() => setAttempt(attempt + 1)}>Reintentar</button></div>
        : hasSaved && !products ? <p role="status">Cargando tus guardados…</p>
        : visible.length ? <ul>{visible.map(product => <li key={product.id}>
          <img src={getDisplayImageUrl(product.main_image_url, { width: 140, height: 140, resize: 'contain' })} alt="" width="68" height="68" loading="lazy" onError={imageFallback} />
          <div><h2>{product.name}</h2><Link className="cz-text-link" to={'/producto/' + product.slug}>Abrir ficha y materiales <ArrowRight size={14} /></Link></div>
          <button type="button" onClick={() => copyPost(product)}><Copy size={16} aria-hidden="true" /> Copiar publicación</button>
        </li>)}</ul> : <section className="cz-material-empty"><h2>Tus productos guardados aparecerán acá</h2><p>Marcá un producto en el catálogo para preparar su publicación.</p></section>}
      <div aria-live="polite">{feedback}</div>
      {manualText && <textarea aria-label="Texto de la publicación" readOnly value={manualText} onFocus={event => event.target.select()} />}
      <Link className="cz-action" to="/catalogo">Ver catálogo <ArrowRight size={18} /></Link>
    </article>
  )
}
