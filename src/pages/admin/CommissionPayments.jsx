import { allPages, matchesWords } from '../../lib/recordSearch'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminDataTable, AdminPageHeader, MoneyCell } from '../../components/AdminUX'
import { getCommissionBatches } from '../../lib/adminCommissionsApi'
import { supabase } from '../../lib/supabase'
import { formatDatePy } from '../../lib/dateUtils'
import { paymentStatusLabel } from '../../lib/commissionConstants'

export function CommissionPayments() {
  const [rows, setRows] = useState([])
  const [batches, setBatches] = useState([])
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [params,setParams] = useSearchParams()
  const status = params.get('estado') || 'pending'
  const reseller = params.get('revendedor')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setPage(0)
    setLoading(true); setError('')
    const load = async () => {
      try {
        let query = supabase.from('commission_payments').select('id,status,net_paid,payment_date,reseller:profiles(full_name),batch:commission_batches(period_start,period_end)').eq('status',status)
        if (reseller) query = query.eq('reseller_id',reseller)
        const [result, batchRows] = await Promise.all([
          allPages(query.order('created_at', { ascending: false }).order('id')),
          getCommissionBatches()
        ])
        if (active) { setRows(result); setBatches(batchRows) }
      } catch (err) { if (active) setError(err.message) }
      finally { if (active) setLoading(false) }
    }
    load()
    return () => { active = false }
  }, [status,reseller])
  const filtered = rows.filter(r=>matchesWords([r.reseller?.full_name,r.batch?.period_start,r.batch?.period_end,r.net_paid].join(' '),search))
  return <div className="admin-page ax-page">
    <AdminPageHeader title={status==='paid' ? 'Historial de pagos' : 'Liquidaciones'} actions={<Link className="secondary-button" to="/admin/comisiones">Comisiones</Link>} />
    <nav className="desk-tabs" aria-label="Comisiones"><Link to="/admin/comisiones">Por liquidar</Link><Link aria-current={status!=='paid'?'page':undefined} to="/admin/comisiones/pagos">Liquidaciones</Link><Link aria-current={status==='paid'?'page':undefined} to="/admin/comisiones/pagos?estado=paid">Historial de pagos</Link></nav>
    {reseller && <Link to={'/admin/comisiones/pagos?estado='+status}>Ver todos los revendedores</Link>}
    {error && <p role="alert" className="error-box">{error}</p>}
    <label>Estado<select value={status} onChange={(e) => { setParams({...Object.fromEntries(params),estado:e.target.value}); setPage(0) }}><option value="pending">En liquidacion</option><option value="paid">Pagado</option><option value="cancelled">Cancelado</option></select></label>
    <label className="ax-search-field">Buscar liquidación<input type="search" value={search} onChange={e=>{setPage(0);setSearch(e.target.value)}}/></label>
    <AdminDataTable rows={filtered.slice(page*50,page*50+50)} loading={loading} empty="Sin liquidaciones en este estado." columns={[
      { key: 'reseller', label: 'Revendedor', render: (p) => p.reseller?.full_name },
      { key: 'period', label: 'Periodo', render: (p) => `${formatDatePy(p.batch?.period_start)} - ${formatDatePy(p.batch?.period_end)}` },
      { key: 'status', label: 'Estado', render: (p) => paymentStatusLabel(p.status) },
      { key: 'net', label: 'Neto', render: (p) => <MoneyCell value={p.net_paid} /> },
      { key: 'detail', label: 'Detalle', render: (p) => <Link to={`/admin/comisiones/pagos/${p.id}`}>Ver liquidacion</Link> }
    ]} />
    <div className="ax-actions"><button disabled={!page || loading} onClick={() => setPage((n) => n - 1)}>Anterior</button><button disabled={(page+1)*50 >= filtered.length || loading} onClick={() => setPage((n) => n + 1)}>Siguiente</button></div>
    <section className="ax-panel"><h2>Lotes semanales</h2><AdminDataTable searchLabel="Buscar lote por fecha" searchText={r=>[r.period_start,r.period_end,formatDatePy(r.period_start),formatDatePy(r.period_end)].join(' ')} rows={batches} loading={loading} empty="Sin lotes registrados." columns={[
      { key: 'period_start', label: 'Desde', render: (b) => formatDatePy(b.period_start) },
      { key: 'period_end', label: 'Hasta', render: (b) => formatDatePy(b.period_end) },
      { key: 'payment_day', label: 'Pago programado', render: (b) => formatDatePy(b.payment_day) },
      { key: 'detail', label: 'Accion', render: (b) => <Link to={`/admin/comisiones/${b.id}`}>Ver ventas y preparar liquidacion</Link> }
    ]} /></section>
  </div>
}
