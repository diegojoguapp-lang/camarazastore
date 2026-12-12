import { operationRange } from './operationDates.js'
import { datesBetween, isSellingDay, targetForDay } from './salesPace.js'
import { movementFlow } from './financeCharts.js'

export function joinTransfers(rows) {
  const incoming = new Map(rows.filter(r => r.transfer_id && r.movement_type === 'transfer_in').map(r => [r.transfer_id,r]))
  const paired = new Set(rows.filter(r => r.movement_type === 'transfer_out' && incoming.has(r.transfer_id)).map(r => r.transfer_id))
  return rows.filter(r => !(r.movement_type === 'transfer_in' && paired.has(r.transfer_id)))
    .map(r => r.movement_type === 'transfer_out' && paired.has(r.transfer_id) ? {...r,destination:incoming.get(r.transfer_id)} : r)
}

export function accountsWithDrawers(accounts, funds) {
  const assigned = new Map()
  for (const fund of funds) {
    const current = assigned.get(fund.account_id)
    assigned.set(fund.account_id, {
      balance: fund.account_total,
      held: (current?.held || 0) + Number(fund.in_drawer || 0),
      legacy: current?.legacy || fund.uses_float === false
    })
  }
  return accounts.map(account => {
    const fund = assigned.get(account.id)
    const balance = Number(fund?.balance ?? account.current_balance)
    return {...account, current_balance:balance, legacyTurn:!!fund?.legacy,
      inDrawer:fund?.legacy ? Math.max(0,balance) : fund?.held || 0}
  })
}

export function accountHistory(accounts, movements, from, today) {
  const days = datesBetween(from,today)
  const active = new Set(accounts.filter(a=>a.is_active).map(a=>a.id))
  const change = new Map(accounts.map(a=>[a.id,new Map()]))
  const rows = []
  for (const entry of movements) {
    const {business_day:day,account_id:id} = entry
    if (day < from || day > today || !change.has(id)) continue
    if (active.has(id)) rows.push(entry)
    const delta = Number(entry.amount)*(entry.direction==='income'?1:-1)
    const map = change.get(id)
    map.set(day,(map.get(day)||0)+delta)
  }
  // Reconstruct closing balances backwards, including both legs of transfers.
  // An opening_balance entry dates the initial capital already included in the RPC balance.
  const total = days.map(()=>0)
  const history = new Map()
  let held=0, start=0
  for (const account of accounts) {
    const values=[]
    let balance=account.current_balance
    const included=active.has(account.id)
    for (let i=days.length-1;i>=0;i--) {
      values[i]=balance
      if (included) total[i]+=balance
      balance-=change.get(account.id).get(days[i])||0
    }
    if (included) { held+=account.inDrawer; start+=balance }
    history.set(account.id,values)
  }
  return {days,history,total,held,start,flow:movementFlow(rows,from,today)}
}

export function salesTarget(data,month,schedule,model,scope) {
  const {plan,reference}=model
  const {from,to}=operationRange('month',month+'-01')
  const first=data.today>from?data.today:from
  const sunday=operationRange('this_week',first).to
  const end=scope==='week' && sunday<to?sunday:to
  const days=datesBetween(first,end).filter(day=>isSellingDay(day,schedule))
  let amount=scope==='day'?plan.dailySales:plan.remainingSales
  if(scope==='week' && amount!==null) amount=days.reduce((n,d)=>n+targetForDay(d,data,model,schedule).sales,0)
  if(!plan.days && scope!=='month') amount=null
  const estimate=count=>amount===0?0:amount!=null && reference?.collected>0 && count>0?Math.ceil(amount*count/reference.collected):null
  return {amount,days:days.length,end,orders:estimate(reference?.orders),units:estimate(reference?.units)}
}
