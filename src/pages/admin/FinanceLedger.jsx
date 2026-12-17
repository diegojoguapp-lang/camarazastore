import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownLeft, ArrowRight, ArrowRightLeft, ArrowUpRight, Banknote, ChevronRight, Download, Eye, EyeOff, Landmark, MoreHorizontal, Plus, Search, Smartphone, Wallet, X } from 'lucide-react'
import { AdminModal } from '../../components/AdminUX'
import { AccountWallet } from './AccountWallet'
import { matchesWords } from '../../lib/recordSearch'
import { shiftDate } from '../../lib/operationDates'
import { formatDatePy } from '../../lib/dateUtils'
import { saleCode } from '../../lib/businessOperations'
import { accountHistory, joinTransfers } from '../../lib/financeDesk'
import { movementFlow } from '../../lib/financeCharts'
import { Money, Toggle, LineChart, gs, pct, pctCss, shortDate } from './FinanceVisuals'

const movementNames = {opening_balance:'Saldo inicial',sale_income:'Cobro de venta',commission_payment:'Pago de comisión',expense:'Gasto',cash_adjustment:'Ajuste de caja',manual_income:'Ingreso manual',manual_expense:'Egreso manual',purchase_payment:'Pago de compra',transfer_in:'Transferencia recibida',transfer_out:'Transferencia enviada',reversal:'Reversión'}
const sources={wallet_adjustment:'Ajuste de saldo',wallet_withdrawal:'Retiro',financial_account:'Apertura de cuenta',sale:'Venta',transfer:'Entre cuentas',expense:'Gasto',purchase:'Compra',cash_session:'Turno de caja',commission_payment:'Comisiones',manual:'Manual'}
const source=r=>r.transfer_id?'transfer':r.source_type==='pos_split'?'sale':r.source_type
const origin=r=>sources[source(r)] || r.source_type || '—'
const walletNames={adjust:'Ajuste de saldo',total:'Ajuste del total',out:'Retiro de dinero'}
const title=r=>walletNames[r.wallet_kind] || (r.destination?'Transferencia interna':movementNames[r.movement_type] || r.movement_type)
const accountName=r=>(r.account?.name||'—')+(r.destination?' → '+(r.destination.account?.name||'—'):'')
const signed=n=>(n>0?'+ ':n<0?'− ':'')+gs(Math.abs(n))
const time=value=>formatDatePy(value,{timeStyle:'medium'})
const movementDate=value=>formatDatePy(value,{dateStyle:'short',timeStyle:'medium'})
const colors=['#345f51','#658e78','#91ad7d','#c89053','#58818a']
const types={bank:[Landmark,'Banco'],wallet:[Smartphone,'Billetera'],cash:[Banknote,'Efectivo'],other:[Wallet,'Otra']}

function exportRows(rows) {
  const safe=value=>'"'+String(value??'').replace(/^\s*[+=@-]/,"'$&").replaceAll('"','""')+'"'
  const table=[['Fecha y hora','Operador','Tipo','Concepto','Cuenta','Origen','Pedido','Entrada (Gs.)','Salida (Gs.)','Transferencia (Gs.)','Referencia'],
    ...rows.map(r=>[movementDate(r.occurred_at),r.movement_operator,title(r),r.description,accountName(r),origin(r),r.sale_number?saleCode(r):'',
      !r.transfer_id && r.direction==='income'?r.amount:'',!r.transfer_id && r.direction==='expense'?r.amount:'',r.transfer_id?r.amount:'',r.reference||r.id])]
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob(['\uFEFF'+table.map(row=>row.map(safe).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
  link.download='Movimientos.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}

function MovementDetail({detail,hidden,onClose}) {
  if(!detail)return null
  const amount=value=>value==null?null:hidden?'••••••':gs(value)
  const fields=detail?[
    ['Cuenta',accountName(detail)],['Fecha y hora',movementDate(detail.occurred_at)],['Operador',detail.movement_operator],
    ['Saldo anterior',amount(detail.balance_before)],['Saldo posterior',amount(detail.balance_after)],
    ['Destino antes',amount(detail.destination_before)],['Destino después',amount(detail.destination_after)],
    ['Total anterior',amount(detail.total_before)],['Total después',amount(detail.total_after)],
    ['Origen',origin(detail)],['Motivo',detail.wallet_reason||detail.description],['Referencia',detail.reference],
    ['Turno',detail.cash_session_id || (detail.source_type==='cash_session' && detail.source_id)],
    ['Transferencia',detail.transfer_id],['Movimiento',detail.id],['Contrapartida',detail.destination?.id],
    ['Pedido',detail.sale_number && <Link to={'/admin/ventas/'+detail.source_id}>{saleCode(detail)}</Link>],
    ['Creado por',detail.order_creator],['Fecha del pedido',detail.order_created_at && movementDate(detail.order_created_at)]
  ]:[]
  return <AdminModal open title={title(detail)} onClose={onClose}>
    <div className="movement-info"><strong>{amount(detail.amount)}</strong>
      {fields.filter(([,v])=>v).map(([label,value])=><div key={label}><span>{label}</span><b>{value}</b></div>)}
    </div>
  </AdminModal>
}

function Ledger({rows,hidden=false}) {
  const [detail,setDetail]=useState(null)
  return <div className="ledger">{rows.map(r=>{
    const income=r.direction==='income'
    const Icon=r.transfer_id?ArrowRightLeft:income?ArrowDownLeft:ArrowUpRight
    const tone=r.transfer_id||r.source_type==='wallet_adjustment'?'neutral':income?'plus':'minus'
    return <div key={r.id} className="ledger-row">
      <div className="withicon"><span className={'appicon '+tone}><Icon/></span><span>
        <button className="row-link" onClick={()=>setDetail(r)}><b>{r.description||title(r)}</b></button>
        <small>{title(r)} · {origin(r)} {r.sale_number && <Link to={'/admin/ventas/'+r.source_id}>{saleCode(r)}</Link>}</small>
        {r.order_creator && <small>Pedido de {r.order_creator}</small>}</span></div>
      <span className="ledger-account">{accountName(r)}</span>
      <span className="ledger-date">{formatDatePy(r.business_day)}<small>{time(r.occurred_at)} · {r.movement_operator||'—'}</small></span>
      <strong className={tone}>{hidden?'•••••• Gs.':r.destination?gs(r.amount):signed((income?1:-1)*Number(r.amount))}</strong>
      <button className="plain" aria-label={'Detalle de '+(r.description||title(r))} onClick={()=>setDetail(r)}><ChevronRight/></button>
    </div>
  })}
  <MovementDetail detail={detail} hidden={hidden} onClose={()=>setDetail(null)}/>
  </div>
}

export function Accounts({accounts,movements,today,pending,open,loading,onManage}) {
  const [detail,setDetail]=useState(null)
  const [hidden,hide]=useState(false)
  const [period,setPeriod]=useState('month')
  const [scope,setScope]=useState('active')
  const from=period==='month'?today.slice(0,7)+'-01':shiftDate(today,-6)
  const {total:series,start,held,history,days,flow}=useMemo(()=>accountHistory(accounts,movements||[],from,today),[accounts,movements,from,today])
  const total=series.at(-1)
  const available=Math.max(0,total-held)
  const free=pending==null?null:Math.max(0,available-pending)
  const safe=n=>hidden?'•••••• Gs.':gs(n)
  const parts=[
    ['Libre después de reservar',free,'#c9eaac'],
    ['Reserva para deudas',pending==null?null:Math.min(available,pending),'#f5c98c'],
    ['Efectivo en turno',held,'#8eb5ac']
  ]
  const visible=accounts.filter(a=>scope==='all' || (scope==='active'?a.is_active:!a.is_active))
  const positive=accounts.reduce((sum,a)=>sum+(a.is_active?Math.max(0,a.current_balance):0),0)
  const change=total-start
  return <>
    <AccountWallet accounts={accounts} movements={movements} today={today} hidden={hidden} hide={hide} open={open} inspect={setDetail} loading={loading}/>
    <MovementDetail detail={detail} hidden={hidden} onClose={()=>setDetail(null)}/>
    <details className="wallet-history">
      <summary>Historial de saldos, reservas y administración de cuentas</summary>
      <div className="page">
    <div className="pair">
      <section className="paper balance">
        <div className="between"><div className="minor">Saldo total <button className="plain" aria-label={hidden?'Mostrar importes':'Ocultar importes'} onClick={()=>hide(!hidden)}>{hidden?<EyeOff/>:<Eye/>}</button></div>
          <Toggle title="Historial del saldo" items={[['week','7 días'],['month','Este mes']]} value={period} onChange={setPeriod}/></div>
        <Money value={total} hidden={hidden}/>
        {!movements?<p className="muted">Historial no disponible. Actualizá para reintentar.</p>:hidden?<div className="curve hidden">Importes ocultos</div>:<>
          <div className="trend-text"><span className={change>=0?'plus':'minus'}>{change>=0?<ArrowUpRight/>:<ArrowDownLeft/>}{signed(change)}</span>desde el {shortDate(from)}</div>
          <LineChart key={from} values={series} dates={days}/>
          <div className="accounts-flow"><span>Entradas <b className="plus">+ {gs(flow.income)}</b></span><span>Salidas <b className="minus">− {gs(flow.expense)}</b></span></div>
        </>}
      </section>
      <section className="paper forest liquid">
        <div className="minor"><Wallet/> Disponible para usar</div>
        <Money value={free} hidden={hidden}/>
        <div className="allocation fin-distribution" role="img" aria-label="Distribución del saldo">{parts.map(([label,v,color])=><i key={label} style={{flex:v||0,background:color}}/>)}</div>
        {parts.map(([label,v,color])=><div key={label} className="shareline"><span className="key"><i style={{background:color}}/>{label}</span><b>{safe(v)}</b></div>)}
        <p>{pending==null?'No se pudo consultar el plan del mes.':pending>available?'Falta reservar '+safe(pending-available):'Reserva estimada según las cuotas pendientes del mes.'}</p>
        <Link className="linkto" to="/admin/meta-mensual#deudas-mensuales">Ver deudas del mes <ArrowRight/></Link>
      </section>
    </div>
    <section className="paper tablebox">
      <div className="boxhead"><h2>Mis cuentas <small>{visible.length}</small></h2><div className="actions">
        <select value={scope} aria-label="Mostrar cuentas" onChange={e=>setScope(e.target.value)}><option value="active">Activas</option><option value="archived">Archivadas</option><option value="all">Todas</option></select>
        <button className="outline" onClick={()=>open('create')}><Plus/> Nueva cuenta</button></div></div>
      <div className="account-grid legend"><span>Cuenta</span><span>{period==='month'?'Este mes':'Últimos 7 días'}</span><span>Del saldo positivo</span><span>Saldo actual</span><span/></div>
      {visible.map((a,i)=>{
        const [Icon,label]=types[a.account_type]||types.other
        const color=colors[i%colors.length]
        const share=positive && a.is_active && a.current_balance>=0?a.current_balance/positive:null
        return <div className="account-grid account-row" key={a.id}>
          <Link className="withicon" to={'/admin/finanzas?vista=movimientos&cuenta='+a.id}><span className={'appicon '+a.account_type} style={{'--chip':color}}><Icon/></span>
            <span><b>{a.name}</b><small>{a.is_active?a.bank_name||label:'Archivada'}</small>
            {a.legacyTurn?<small>Turno anterior sin fondo separado</small>:a.is_cash_account&&<small>Tesorería {safe(a.current_balance-a.inDrawer)} · Turno {safe(a.inDrawer)}</small>}</span></Link>
          {movements&&!hidden?<LineChart small values={history.get(a.id)} color={color}/>:<span className="mini-line"/>}
          <span className="portion">{share!=null&&!hidden?<><span className="track"><i style={{width:pctCss(share),background:color}}/></span>{pct(share)}</>:'—'}</span>
          <strong>{safe(a.current_balance)}</strong>
          <button className="plain" aria-label={'Administrar '+a.name} title="Administrar cuenta" onClick={()=>onManage(a)}><MoreHorizontal/></button>
        </div>
      })}
      {!visible.length&&<p className="empty">Sin cuentas en esta selección.</p>}
    </section>
      </div>
    </details>
  </>
}

const empty={q:'',account:'',direction:'',from:'',to:'',source:''}
const dateRange=b=>shortDate(b.from)+(b.from===b.to?'':' – '+shortDate(b.to))
export function Movements({rows,accounts,today,account,saleId,expenseId}) {
  const [filter,setFilter]=useState({...empty,account})
  const [limit,setLimit]=useState(12)
  const [hover,setHover]=useState(null)
  const [selection,pick]=useState(null)
  function change(fields){
    setFilter(prev=>({...prev,...fields}))
    setLimit(12)
    setHover(null)
    pick(null)
  }
  const periods={today:today,week:shiftDate(today,-6),month:today.slice(0,7)+'-01',all:''}
  const chosen=Object.keys(periods).find(key=>filter.from===periods[key] && filter.to===(key==='all'?'':today))
  const scope=useMemo(()=>{
    const paired=joinTransfers(rows)
    return paired.filter(r=>(!filter.account||filter.account===r.account_id||filter.account===r.destination?.account_id) &&
      (!filter.direction || (filter.direction==='transfer'?r.transfer_id:!r.transfer_id && filter.direction===r.direction)) &&
      (!filter.from||r.business_day>=filter.from) && (!filter.to||r.business_day<=filter.to) &&
      (!filter.source || source(r)===filter.source) &&
      matchesWords([r.sale_number&&saleCode(r),r.movement_operator,r.order_creator,r.description,r.reference,accountName(r),r.amount,title(r),origin(r)].join(' '),filter.q))
  },[rows,filter])
  const flow=useMemo(()=>movementFlow(scope,filter.from,filter.to),[scope,filter.from,filter.to])
  const selected=flow.bins.find(b=>b.from===selection?.from && b.to===selection?.to)
  const visible=selected?scope.filter(r=>r.business_day>=selected.from&&r.business_day<=selected.to):scope
  const total=selected||flow
  const peak=Math.max(1,...flow.bins.flatMap(b=>[b.income,b.expense]))
  const active=flow.bins.find(b=>b.from===hover?.from)||selected
  const restricted=saleId||expenseId
  return <div className="page">
    {restricted&&<p className="filter-note">{saleId?'Cobros del pedido seleccionado':'Movimiento del gasto seleccionado'} <Link to="/admin/finanzas?vista=movimientos">Ver todos los movimientos</Link></p>}
    <section className="paper cashflow fin-flow">
      <div className="cashflow-overview">
        <div className="minor">Flujo neto {selected?' · '+dateRange(selected):''}</div><Money value={total.income-total.expense}/>
        <div className="flowline"><span><ArrowDownLeft className="plus"/> Entradas</span><b>+ {gs(total.income)}</b></div>
        <div className="flowline"><span><ArrowUpRight className="minus"/> Salidas</span><b>− {gs(total.expense)}</b></div>
        <small>Excluye saldos iniciales, ajustes de saldo y transferencias internas.</small>
      </div>
      <div className="chart-pane">
        <div className="between"><div className="chartlegend"><span className="key"><i/>Entradas</span><span className="key"><i/>Salidas</span></div>
          <Toggle title="Período" items={[['today','Hoy'],['week','7 días'],['month','Este mes'],['all','Todo']]} value={chosen}
            onChange={key=>change({from:periods[key],to:key==='all'?'':today})}/></div>
        {flow.bins.length?<><div className="flowbars fin-bars-graph" role="group" aria-label="Filtrar movimientos por fecha">
          {flow.bins.map((b,i)=><button key={b.from} aria-pressed={selected?.from===b.from} aria-label={dateRange(b)+'. Entradas '+gs(b.income)+', salidas '+gs(b.expense)}
            onPointerEnter={()=>setHover(b)} onPointerLeave={()=>setHover(null)} onFocus={()=>setHover(b)} onBlur={()=>setHover(null)}
            onClick={()=>{pick(selected?.from===b.from?null:b);setLimit(12)}}>
            <span><i style={{height:pctCss(b.income/peak*.96)}}/></span><span><i style={{height:pctCss(b.expense/peak*.96)}}/></span>
            <small>{b.from===today?'Hoy':b.from===b.to?Number(b.from.slice(-2)):i%2===0?shortDate(b.from):''}</small>
          </button>)}
        </div>
        <div className="chartcaption">{active?dateRange(active)+' · Entradas '+gs(active.income)+' · Salidas '+gs(active.expense):
          formatDatePy(flow.bins[0].from)+' – '+formatDatePy(flow.bins.at(-1).to)+' · Elegí una barra para filtrar.'}</div></>:<p className="empty">Sin entradas ni salidas en esta selección.</p>}
      </div>
    </section>
    <section className="paper tablebox">
      <div className="boxhead"><h2>Historial <small>{visible.length}</small></h2><button disabled={!visible.length} className="outline" onClick={()=>exportRows(visible)}><Download/> Exportar CSV</button></div>
      <div className="filters"><label className="lookup"><Search/><input type="search" placeholder="Buscar movimientos" aria-label="Buscar movimientos" value={filter.q} onChange={e=>change({q:e.target.value})}/></label>
        <select aria-label="Cuenta" value={filter.account} onChange={e=>change({account:e.target.value})}><option value="">Todas las cuentas</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select aria-label="Tipo de flujo" value={filter.direction} onChange={e=>change({direction:e.target.value})}><option value="">Todos los tipos</option><option value="income">Entradas</option><option value="expense">Salidas</option><option value="transfer">Transferencias</option></select>
        {selected&&<button className="outline" onClick={()=>pick(null)}>{dateRange(selected)} <X/></button>}
        {(selected||Object.values(filter).some(Boolean))&&<button className="text-button" onClick={()=>change(empty)}>Limpiar</button>}
      </div>
      <details className="advanced"><summary>Período y origen{filter.source?' · '+sources[filter.source]:''}</summary>
        <div className="filters">
          <label>Desde<input type="date" max={filter.to||undefined} value={filter.from} onChange={e=>change({from:e.target.value})}/></label>
          <label>Hasta<input type="date" min={filter.from||undefined} value={filter.to} onChange={e=>change({to:e.target.value})}/></label>
          <label>Origen<select value={filter.source} onChange={e=>change({source:e.target.value})}><option value="">Todos</option>
            {Object.entries(sources).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        </div></details>
      <div className="ledger-row legend"><span>Concepto y origen</span><span>Cuenta</span><span>Fecha y operador</span><span>Importe</span><span/></div>
      <Ledger rows={visible.slice(0,limit)}/>
      {!visible.length&&<p className="empty">Sin movimientos para estos filtros.</p>}
      {visible.length>limit&&<button className="loadmore" onClick={()=>setLimit(limit+25)}>Ver más movimientos <ChevronRight/></button>}
    </section>
  </div>
}
