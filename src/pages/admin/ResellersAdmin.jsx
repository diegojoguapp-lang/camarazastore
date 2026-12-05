import { matchesWords } from '../../lib/recordSearch'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminDataTable, AdminPageHeader, MoneyCell, DateCell } from '../../components/AdminUX'
import { getBusinessResellers } from '../../lib/adminBusinessApi'
import { getResellers } from '../../lib/resellerApi'

export function ResellersAdmin() {
  const [rows,setRows] = useState([])
  const [search,setSearch] = useState('')
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try {
      const [accounts,performance] = await Promise.all([getResellers(),getBusinessResellers()])
      const byId = new Map(performance.map(row => [row.reseller_id || row.id,row]))
      setRows(accounts.map(account => ({...byId.get(account.id),...account})))
    } catch(reason) { setError(reason.message) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])
  const filtered = rows.filter(row => matchesWords([row.full_name,row.reseller_code,row.email,row.phone,row.city].join(' '), search))
  return <div className="admin-page ax-page"><AdminPageHeader title="Revendedores" actions={<Link className="secondary-button" to="/admin/seguridad">Administrar accesos</Link>}/>
    <label className="ax-search-field">Buscar revendedor<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nombre, código, teléfono, ciudad o correo"/></label>
    {error && <p role="alert">{error} <button onClick={load}>Reintentar</button></p>}
    <AdminDataTable loading={loading} rows={filtered} empty="Sin revendedores para esta búsqueda." columns={[
      {key:'full_name',label:'Revendedor'},{key:'reseller_code',label:'Código'},{key:'phone',label:'Teléfono'},
      {key:'delivered_month',label:'Entregados del mes',render:r=>r.delivered_month ?? 0},
      {key:'revenue_month',label:'Ventas del mes',render:r=><MoneyCell value={r.revenue_month || 0}/>},
      {key:'commission_pending',label:'Comisión pendiente',render:r=><MoneyCell value={r.commission_pending || 0}/>},
      {key:'last_sale_at',label:'Última venta',render:r=>r.last_sale_at ? <DateCell value={r.last_sale_at}/> : '—'},
      {key:'active',label:'Estado',render:r=>r.is_active ? 'Activo' : 'Inactivo'},
      {key:'detail',label:'Detalle',render:r=><Link to={'/admin/comisiones?revendedor='+encodeURIComponent(r.reseller_code || r.full_name)}>Ver comisiones</Link>}
    ]}/></div>
}
