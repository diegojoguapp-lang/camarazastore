import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronRight, Plus } from 'lucide-react'
import { AdminMetric, AdminPageHeader, DateCell, MoneyCell } from '../../components/AdminUX'
import { getPurchases } from '../../lib/adminPurchasesApi'
import { getSuppliers } from '../../lib/adminInventoryApi'
import { rank } from '../../lib/catalogSearch'
import { formatGs } from '../../lib/utils'
import { MerchDrawer, MerchTable, MerchTools } from './Merchandise'
import { PurchaseDetail } from './PurchaseDetail'
import { PurchaseForm } from './PurchaseForm'

const code = row => 'COM-' + row.id.slice(0,8).toUpperCase()
const units = row => (row.items||[]).reduce((sum,item) => sum + Number(item.quantity),0)
const tabs = [['all','Todas'],['draft','Por recibir'],['confirmed','Recibidas'],['cancelled','Canceladas']]
const states = {draft:'Por recibir',confirmed:'Recibida',cancelled:'Cancelada'}

export function PurchasesAdmin() {
  const [params,setParams] = useSearchParams()
  const [purchases, setPurchases] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [supplier, choose] = useState(params.get('proveedor') || 'all')
  const [status, filter] = useState('all')
  const [query, search] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [sheet, show] = useState(null)
  function load() {
    setError('')
    setLoading(true)
    Promise.all([getPurchases(), getSuppliers({includeInactive:true})])
      .then(([orders,partners])=>{setPurchases(orders); setSuppliers(partners)})
      .catch(err=>setError(err.message || 'No se pudieron cargar las compras.'))
      .finally(()=>setLoading(false))
  }
  useEffect(load,[])
  useEffect(()=>{
    if (!params.get('compra')) return
    show(params.get('compra'))
    const next = new URLSearchParams(params)
    next.delete('compra')
    setParams(next,{replace:true})
  },[params,setParams])
  const matched = purchases.filter(row=>(supplier==='all' || row.supplier_id===supplier) &&
    rank(query,[code(row),row.supplier?.name,row.notes,row.purchase_date,...(row.items||[]).map(i=>i.product_name_snapshot)].join(' ')))
  const byState = key => matched.filter(row=>key==='all'||row.status===key)
  const confirmed = byState('confirmed')
  const list = byState(status)
  return <div className="admin-page ax-page mc mc-purchases">
    <AdminPageHeader title="Compras" actions={<button className="primary-button" onClick={()=>show('new')}><Plus size={16}/>Nueva compra</button>}/>
    {error&&<div className="error-box">{error}</div>}
    <div className="mc-metrics">
      <AdminMetric label="Importe recibido" value={formatGs(confirmed.reduce((sum,r)=>sum+Number(r.total_amount),0))}/>
      <AdminMetric label="Compras recibidas" value={confirmed.length}/>
      <AdminMetric label="Unidades ingresadas" value={confirmed.reduce((sum,r)=>sum+units(r),0)}/>
      <AdminMetric label="Por recibir" value={byState('draft').length}/>
    </div>
    <MerchTools tabs={tabs.map(([k,t])=>[k,t,byState(k).length])} active={status} change={filter} query={query}
      search={search} hint="Buscar compra, proveedor o producto" supplier={supplier} suppliers={suppliers} selectSupplier={choose}
      count={list.length+' compras'} reset={()=>{filter('all');choose('all');search('')}}/>
    <MerchTable rows={list} loading={loading} empty={purchases.length?'No hay compras para estos filtros.':'Todavía no hay compras. Creá una compra y revisala antes de ingresar el stock.'} columns={[
      {key:'code',label:'Proveedor',cls:'mc-identity',value:r=>r.supplier?.name||'',render:r=><button className="mc-item" onClick={()=>show(r.id)}><span>{r.supplier?.name||'Sin proveedor'}<small>{code(r)}</small></span></button>},
      {key:'date',label:'Fecha',cls:'mc-num',value:r=>r.purchase_date,render:r=><DateCell value={r.purchase_date}/>},
      {key:'units',label:'Unidades',cls:'mc-num',value:units},
      {key:'amount',label:'Importe',cls:'mc-num',value:r=>Number(r.total_amount),render:r=><MoneyCell value={r.total_amount}/>},
      {key:'pay',label:'Pago registrado',cls:'mc-extra',render:r=>r.payment_registered?r.account?.name||'Sí':r.status==='confirmed'?'Sin registrar':'—'},
      {key:'status',label:'Estado',cls:'mc-state',render:r=><span className={'mc-tag '+({draft:'amber',confirmed:'green',cancelled:'red'}[r.status]||'')}>{states[r.status]||r.status}</span>},
      {key:'actions',label:'Acción',cls:'mc-end',render:r=><button onClick={()=>show(r.id)}>{r.status==='draft'?'Revisar':'Ver'}<ChevronRight size={16}/></button>}
    ]}/>
    {sheet&&<MerchDrawer title={sheet==='new'?'Nueva compra':'Compra · '+code({id:sheet})} onClose={()=>show(null)}>
      {sheet==='new'?<PurchaseForm onSaved={id=>{load();show(id)}}/>:<PurchaseDetail key={sheet} purchaseId={sheet} onConfirmed={load} onClose={()=>show(null)}/>}
    </MerchDrawer>}
  </div>
}
