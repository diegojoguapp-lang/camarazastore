import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { AdminDataTable, AdminPageHeader, MoneyCell, RowActions } from '../../components/AdminUX'
import { deleteProduct, getProducts, updateProductStatus } from '../../lib/api'
import { getProductAdminDetailsList } from '../../lib/adminInventoryApi'
import { printBarcode, eanBars } from '../../lib/barcode'
import { imageFallback, internalStatusLabel } from '../../lib/utils'

export function ProductList() {
  const savedProduct = useLocation().state?.savedProduct
  const [products, setProducts] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [channelFilter, setChannelFilter] = useState('all')

  const load = () => {
    setLoading(true)
    Promise.all([getProducts({ includeHidden: true }), getProductAdminDetailsList()])
      .then(([productRows, detailRows]) => {
        const detailMap = new Map(detailRows.map((detail) => [detail.product_id, detail]))
        setProducts(productRows.map((product) => ({
          ...product,
          admin_details: detailMap.get(product.id) || { publish_to_retail: false, publish_to_resellers: true }
        })))
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(load, [])

  const changeStatus = async (id, status) => {
    try {
      setError('')
      setMessage('')
      await updateProductStatus(id, status)
      setMessage('Estado actualizado correctamente.')
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const filteredProducts = products.filter((product) => {
    const retail = Boolean(product.admin_details?.publish_to_retail)
    const resellers = product.admin_details?.publish_to_resellers !== false
    if (channelFilter === 'retail') return retail
    if (channelFilter === 'resellers') return resellers
    if (channelFilter === 'wholesale') return product.internal_status === 'active' && Number(product.trade_price)>0
    if (channelFilter === 'none') return !retail && !resellers && !(product.internal_status === 'active' && Number(product.trade_price)>0)
    return true
  })

  const channelLabel = (product) => {
    const retail = Boolean(product.admin_details?.publish_to_retail)
    const resellers = product.admin_details?.publish_to_resellers !== false
    return [retail && 'Cliente final', resellers && 'Revendedores', product.internal_status === 'active' && Number(product.trade_price)>0 && 'Mayoristas'].filter(Boolean).join(' + ') || 'No publicado'
  }

  const removeProduct = async (product) => {
    if (!window.confirm('Seguro que queres eliminar este producto? Esta accion no se puede deshacer.')) return
    try {
      setError('')
      setMessage('')
      await deleteProduct(product.id)
      setMessage('Producto eliminado correctamente.')
      load()
    } catch (err) {
      setError(err.message || 'Error al eliminar producto')
    }
  }

  return (
    <div className="admin-page ax-page">
      <AdminPageHeader
        title="Productos"
        actions={<><Link className="secondary-button" to="/admin/productos/sin-terminar">Productos sin terminar</Link><Link className="primary-button" to="/admin/productos/nuevo"><Plus size={16} /> Agregar producto</Link></>}
      />

      {savedProduct && <div className="ax-panel" role="status"><strong>{savedProduct.name} · Guardado</strong> {eanBars(savedProduct.barcode || '') && <button type="button" onClick={() => { try { printBarcode(savedProduct.name,savedProduct.barcode) } catch(reason) { setError(reason.message) } }}>Imprimir etiqueta</button>} <Link to="/admin/productos/nuevo">Agregar otro producto</Link></div>}
      {error && <div className="error-box">{error}</div>}
      {message && <div className="toast">{message}</div>}

      <div className="admin-inline-filters">
        {[
          ['all', 'Todos'],
          ['retail', 'Cliente final'],
          ['resellers', 'Revendedores'],
          ['wholesale', 'Mayoristas'],
          ['none', 'No publicados']
        ].map(([value, label]) => (
          <button key={value} type="button" className={channelFilter === value ? 'active' : ''} onClick={() => setChannelFilter(value)}>
            {label}
          </button>
        ))}
      </div>

      <AdminDataTable
        loading={loading}
        searchLabel="Buscar producto por nombre o código" searchText={r=>[r.name,r.barcode,r.admin_details?.sku,r.brand,r.model,r.category].join(' ')} rows={filteredProducts}
        empty="Todavia no cargaste productos."
        columns={[
          { key: 'product', label: 'Producto', render: (product) => (
            <div className="table-product">
              <img src={product.main_image_url || '/placeholder.svg'} alt={product.name} width="44" height="44" loading="lazy" decoding="async" onError={imageFallback} />
              <div><Link to={`/admin/productos/${product.id}/editar`}><strong>{product.name}</strong></Link><span>{product.admin_details?.sku || product.model}</span></div>
            </div>
          ) },
          { key: 'retail', label: 'Minorista', align: 'right', render: p => p.admin_details?.retail_price ? <MoneyCell value={p.admin_details.retail_price}/> : '—' },
          { key: 'trade_price', label: 'Mayorista', align: 'right', render: p => p.trade_price ? <MoneyCell value={p.trade_price}/> : '—' },
          { key: 'wholesale', label: 'Base de reventa', align: 'right', render: (product) => <MoneyCell value={product.wholesale_price} /> },
          { key: 'channels', label: 'Canales', render: (product) => <span className="channel-pill">{channelLabel(product)}</span> },
          { key: 'status', label: 'Estado', render: (product) => <span className="admin-status">{product.public_stock_status === 'agotado' ? 'Agotado' : internalStatusLabel(product.internal_status)}</span> },
          { key: 'actions', label: 'Acciones', render: (product) => (
            <RowActions>
              <Link className="icon-link" to={`/producto/${product.slug}`} title="Ver"><Eye size={16} /></Link>
              <Link className="icon-link" to={`/admin/productos/${product.id}/editar`} title="Editar"><Pencil size={16} /></Link>
              <details className="desk-row-more"><summary>Más</summary><button type="button" onClick={() => changeStatus(product.id, product.internal_status === 'active' ? 'hidden' : 'active')}>{product.internal_status === 'active' ? 'Ocultar' : 'Activar'}</button>
              <button type="button" onClick={() => changeStatus(product.id, 'sold_out')}>Agotado</button>
              <button type="button" className="danger-action" onClick={() => removeProduct(product)}><Trash2 size={14} /> Eliminar</button></details>
            </RowActions>
          ) }
        ]}
      />
    </div>
  )
}
