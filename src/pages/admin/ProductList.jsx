import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { ChevronRight, ClipboardList, ArrowLeftRight, Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { MerchTools, MerchTable, MerchDrawer } from './Merchandise'
import { ProductForm } from './ProductForm'
import { rank, aliases } from '../../lib/catalogSearch'
import { supabase } from '../../lib/supabase'
import { useEffect, useState } from 'react'
import { AdminPageHeader, MoneyCell } from '../../components/AdminUX'
import { deleteProduct, updateProductStatus } from '../../lib/api'
import { getInventoryProducts } from '../../lib/adminInventoryApi'
import { printBarcode, eanBars } from '../../lib/barcode'
import { imageFallback, internalStatusLabel } from '../../lib/utils'

export function ProductList() {
  const [params,setParams]=useSearchParams()
  const [savedProduct,saved]=useState(useLocation().state?.savedProduct)
  const [draftCount,setCount]=useState(0)
  const [query,search]=useState('')
  const [supplier,choose]=useState('all')
  const [sheet,show]=useState(null)
  const [products, setProducts] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [channelFilter, setChannelFilter] = useState('all')

  const load = () => {
    setLoading(true)
    setError('')
    supabase.from('product_drafts').select('id',{count:'exact',head:true}).then(({count})=>setCount(count||0))
    getInventoryProducts().then(setProducts)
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

  useEffect(()=>{
    if(!params.get('ficha'))return
    show({id:params.get('ficha')})
    const next=new URLSearchParams(params)
    next.delete('ficha')
    setParams(next,{replace:true})
  },[params,setParams])
  const suppliers=[...new Map(products.filter(p=>p.supplier).map(p=>[p.supplier.id,p.supplier])).values()].sort((a,b)=>a.name.localeCompare(b.name))
  const matched=products.filter(p=>(supplier==='all'||p.supplier?.id===supplier)&&rank(query,aliases(p)))
  const fits = (product, channelFilter) => {
    const retail = Boolean(product.admin_details?.publish_to_retail)
    const resellers = product.admin_details?.publish_to_resellers !== false
    if (channelFilter === 'retail') return retail
    if (channelFilter === 'resellers') return resellers
    if (channelFilter === 'wholesale') return product.internal_status === 'active' && Number(product.trade_price)>0
    if (channelFilter === 'none') return !retail && !resellers && !(product.internal_status === 'active' && Number(product.trade_price)>0)
    return true
  }
  const filteredProducts=matched.filter(p=>fits(p,channelFilter))

  const channelLabel = (product) => {
    const retail = Boolean(product.admin_details?.publish_to_retail)
    const resellers = product.admin_details?.publish_to_resellers !== false
    return [retail && 'Cliente final', resellers && 'Revendedores', product.internal_status === 'active' && Number(product.trade_price)>0 && 'Mayoristas'].filter(Boolean).join(' + ') || 'No publicado'
  }

  const removeProduct = async (product) => {
    if (!window.confirm('¿Seguro que querés eliminar este producto? Esta acción no se puede deshacer.')) return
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

  const selected=products.find(p=>p.id===sheet?.id)
  const tabs=[['all','Todos'],['retail','Cliente final'],['resellers','Revendedores'],['wholesale','Mayoristas'],['none','Sin publicar']]
  const price=(key,label,value)=>({key,label,value,cls:'mc-num',render:p=>value(p)?<MoneyCell value={value(p)}/>:'—'})
  const pending=draftCount+products.filter(x=>!x.barcode).length
  return (
    <div className="admin-page ax-page mc mc-products">
      <AdminPageHeader title="Productos" actions={<>
        <Link className="secondary-button" to="/admin/productos/sin-terminar"><ClipboardList size={16}/>Sin terminar <span>{pending}</span></Link>
        <button className="primary-button" onClick={()=>show({edit:true})}><Plus size={17}/>Agregar producto</button>
      </>}/>
      {savedProduct && <div className="ax-panel" role="status"><strong>{savedProduct.name} · Guardado</strong> {eanBars(savedProduct.barcode || '') && <button type="button" onClick={() => { try { printBarcode(savedProduct.name,savedProduct.barcode) } catch(reason) { setError(reason.message) } }}>Imprimir etiqueta</button>} <Link to="/admin/productos/nuevo">Agregar otro producto</Link></div>}
      {error && <div className="error-box">{error}</div>}
      {message && <div className="toast">{message}</div>}

      <MerchTools tabs={tabs.map(([k,t])=>[k,t,matched.filter(p=>fits(p,k)).length])} active={channelFilter} change={setChannelFilter}
        query={query} search={search} hint="Buscar por nombre, código o marca" supplier={supplier} selectSupplier={choose} suppliers={suppliers}
        count={filteredProducts.length+' productos'} reset={()=>{search('');choose('all');setChannelFilter('all')}}/>
      <MerchTable rows={filteredProducts} loading={loading} empty={products.length?'No hay productos que coincidan.':'Todavía no cargaste productos.'} columns={[
        {key:'identity',label:'Producto',cls:'mc-identity',value:p=>p.name,render:p=><button className="mc-item" onClick={()=>show({id:p.id})}>
          <img src={p.main_image_url||'/placeholder.svg'} alt="" loading="lazy" onError={imageFallback}/><span>{p.name}<small>{[p.admin_details.sku||p.model,p.supplier?.name].filter(Boolean).join(' · ')}</small></span></button>},
        price('retail','Minorista',p=>Number(p.admin_details.retail_price||0)),price('trade','Mayorista',p=>Number(p.trade_price||0)),price('resale','Base reventa',p=>Number(p.wholesale_price||0)),
        {key:'channels',label:'Canales',cls:'mc-extra',render:p=><button title={channelLabel(p)} onClick={()=>show({id:p.id,edit:true})}>{['Todos', '2 canales'][3-channelLabel(p).split(' + ').length]||channelLabel(p)}</button>},
        {key:'status',label:'Estado',cls:'mc-state',render:p=>{
          const sold=p.internal_status==='sold_out'||p.public_stock_status==='agotado'
          const hidden=p.internal_status==='hidden'
          return <span className={'mc-tag '+(hidden?'':sold?'red':'green')}>{hidden?'Oculto':sold?'Agotado':internalStatusLabel(p.internal_status)}</span>
        }},
        {key:'actions',label:'Acción',cls:'mc-end',render:p=><><button aria-label={'Editar '+p.name} onClick={()=>show({id:p.id,edit:true})}><Pencil size={16}/></button>
          <button aria-label={'Ver '+p.name} onClick={()=>show({id:p.id})}><ChevronRight size={17}/></button></>}
      ]}/>
      {sheet&&<MerchDrawer title={sheet.edit?sheet.id?'Editar producto':'Agregar producto':'Ficha del producto'} onClose={()=>show(null)}>
        {sheet.edit?<ProductForm productId={sheet.id} onSaved={product=>{saved(product);show(null);load()}}/>:
        selected?<div className="mc-profile">
          <img src={selected.main_image_url||'/placeholder.svg'} alt="" onError={imageFallback}/>
          <h2>{selected.name}</h2><p>{selected.admin_details.sku} · {selected.supplier?.name||'Sin proveedor'}</p>
          <dl>{[['Disponible',selected.available_stock_quantity],['Reservado',selected.reserved_stock_quantity],['Minorista',selected.admin_details.retail_price,true],['Mayorista',selected.trade_price,true],['Base de reventa',selected.wholesale_price,true],['Sugerido',selected.suggested_price,true],['Costo',selected.cost_price,true],['Canales',channelLabel(selected)],['Código de barras',selected.barcode]].map(([k,v,m])=><div key={k}><dt>{k}</dt><dd>{m&&v?<MoneyCell value={v}/>:v??'—'}</dd></div>)}</dl>
          <div className="mc-options"><button className="primary-button" onClick={()=>show({...sheet,edit:true})}><Pencil size={16}/>Editar producto</button>
          <Link className="secondary-button" to={'/admin/inventario?movimiento='+selected.id}><ArrowLeftRight size={16}/>Ajustar stock</Link>
          <Link className="secondary-button" to={'/producto/'+selected.slug}><Eye size={16}/>Ver ficha</Link></div>
          <details><summary>Más acciones</summary><div className="mc-options"><button onClick={()=>{show(null);changeStatus(selected.id,selected.internal_status==='active'?'hidden':'active')}}>{selected.internal_status==='active'?'Ocultar':'Activar'}</button>
          <button onClick={()=>{show(null);changeStatus(selected.id,'sold_out')}}>Marcar agotado</button>
          <button className="danger-action" onClick={()=>{show(null);removeProduct(selected)}}><Trash2 size={14}/> Eliminar</button></div></details>
        </div>:<p>{loading?'Cargando…':'No encontramos el producto.'}</p>}
      </MerchDrawer>}
    </div>
  )
}
