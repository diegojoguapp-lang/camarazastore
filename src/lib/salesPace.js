import { businessDate, operationRange, shiftDate } from './operationDates.js'
import { monthlyCashGoal, monthlyFinanceSummary, sellingDaysLeft } from './monthlyFinancePlan.js'

const emptyDay = () => ({ gross:0, collected:0, profit:0, spent:0, orders:0, units:0 })
const moneyColumns = Object.keys(emptyDay())
export const ratio = (amount, count) => count > 0 ? amount / count : null

export function dailySalesLedger(history, entries, today) {
  const days = {}
  for (const sale of history) {
    const day = businessDate(sale.delivered_at)
    if (day > today) continue
    const totals = days[day] ??= emptyDay()
    totals.gross += Number(sale.product_sale_price)
    totals.collected += Number(sale.total_collected)
    totals.profit += Number(sale.camaraza_net_profit)
    totals.orders++
    totals.units += Number(sale.quantity)
  }
  for (const entry of entries) {
    const totals = days[entry.day] ??= emptyDay()
    totals.spent += Number(entry.amount)
  }
  return days
}

export function addDays(rows) {
  const totals = emptyDay()
  for (const row of rows) for (const key of moneyColumns) totals[key] += row[key]
  return totals
}

export function datesBetween(from,to) {
  const days = []
  for (let day=from; day<=to; day=shiftDate(day,1)) days.push(day)
  return days
}

export function pacePeriod(month,today,mode,period,picked) {
  const bounds = operationRange('month',month+'-01')
  const anchor = today < bounds.from ? bounds.from : today > bounds.to ? bounds.to : today
  const upcoming = mode === 'plan'
  const week = operationRange('this_week',anchor)
  const lengths = { seven:7, thirty:30 }
  let from = anchor
  let to = anchor
  if (period === 'day' && picked) from = to = picked
  if (period === 'tomorrow' || period === 'after') from = to = shiftDate(anchor,period==='tomorrow'?1:2)
  if (lengths[period]) {
    if (upcoming) to = shiftDate(anchor,lengths[period]-1)
    else from = shiftDate(anchor,1-lengths[period])
  }
  if (period === 'week') { from = upcoming ? anchor : week.from; to = upcoming ? week.to : anchor }
  if (period === 'month') { from = upcoming ? anchor : bounds.from; to = upcoming ? bounds.to : anchor }
  return {from,to,anchor}
}

export function isSellingDay(day,schedule) {
  const weekday = new Date(day+'T12:00:00Z').getUTCDay()
  return schedule==='all' || (weekday!==0 && (schedule!=='mon-fri' || weekday!==6))
}

export function monthEconomics(data,month,schedule) {
  const plan = monthlyFinanceSummary(data,month,schedule)
  const dates = operationRange('month',month+'-01')
  const elapsed = datesBetween(dates.from,dates.to).filter(day=>day<data.today && isSellingDay(day,schedule)).length
  const costs = plan.posted + plan.pending
  // Today's partial activity is real. Only completed selling days establish the forecast pace.
  const prior = data.ledger && Object.entries(data.ledger).filter(([day])=>day<data.today)
  const earned = prior && prior.reduce((sum,[,row])=>sum+row.profit,0)
  const todayProfit = data.ledger?.[data.today]?.profit || 0
  const stillOpenToday = data.today>=dates.from && data.today<=dates.to && isSellingDay(data.today,schedule)
  const pace = earned == null ? null : ratio(earned,elapsed)
  const expectedTodayExtra = stillOpenToday && pace!==null ? Math.max(0,pace-todayProfit) : 0
  const remainingFullDays = plan.days - Number(stillOpenToday)
  const close = plan.days===0 ? plan.free : (pace===null ? null :
    plan.free + expectedTodayExtra + pace*remainingFullDays)
  const reference = data.ledger && addDays(Object.values(data.ledger))
  const ordersPerDay=prior && ratio(prior.reduce((sum,[,row])=>sum+row.orders,0),elapsed)
  return {plan, close, costs, reference, ordersPerDay, breakEven:costs===0?0:plan.margin>0?Math.ceil(costs/plan.margin):null,
    baseProfitPerDay:(monthlyCashGoal+costs)/sellingDaysLeft(month,dates.from,schedule), goal:monthlyCashGoal}
}

export function simulateClose(plan,ordersPerDay,ticket,margin) {
  if ([ordersPerDay,ticket,margin].some(n=>n===null || !Number.isFinite(n)) || ordersPerDay<0 || ticket<0 || margin>1) return null
  const incomePerOrder=ticket*margin
  const projected=plan.free+plan.days*ordersPerDay*incomePerOrder
  return {projected, gap:Math.max(0,monthlyCashGoal-projected),
    needed:plan.gap===0?0:plan.days>0 && incomePerOrder>0?Math.ceil(plan.gap/(plan.days*incomePerOrder)):null}
}

export function targetForDay(day,data,model,schedule,fallback) {
  if (day<data.today) return null
  const {plan,reference} = model
  let sales = 0
  if (isSellingDay(day,schedule)) {
    if (plan.remainingSales===null || !plan.days) return {sales:null,profit:null,orders:null,units:null}
    // Cumulative rounding allocates each guaraní once, even across partial weeks.
    const daysLeft = sellingDaysLeft(day.slice(0,7),day,schedule)
    const before = plan.days-daysLeft
    sales = Math.round(plan.remainingSales*(before+1)/plan.days)-Math.round(plan.remainingSales*before/plan.days)
  }
  const sample = reference?.orders ? reference : fallback
  const estimate = count => sales===0 ? 0 : sample?.collected>0 && count>0 ? sales*count/sample.collected : null
  return {sales,profit:sales===0?0:sales*plan.margin,orders:estimate(sample?.orders),units:estimate(sample?.units)}
}
