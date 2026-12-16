import { cancellationLabel } from './businessOperations.js'
import { formatDatePy } from './dateUtils.js'

export const metricLabels = {
  revenue:'Facturación', delivered_count:'Pedidos entregados', average:'Ticket promedio',
  cancelled_count:'Cancelados', cancellation_rate:'Tasa de cancelación (%)',
  operating_profit:'Ganancia operativa', margin:'Margen', commissions_generated:'Comisiones',
  expenses:'Gastos operativos', net_profit:'Ganancia neta', cash_income:'Ingresos',
  cash_expense:'Egresos', flow:'Flujo neto', opening:'Saldo inicial', closing:'Saldo final'
}

const percentage = value => value == null ? '' : Number(value).toLocaleString('es-PY',{maximumFractionDigits:2}) + ' %'
const metric = (report, key) => key === 'margin' ? percentage(report[key]) : report[key]

export function reportRows(data, previous, products, cash) {
  const rows = [
    ['Camaraza','Reportes en guaraníes'],
    ['Período',data.date_from,data.date_to],
    ...(previous ? [['Período anterior',previous.date_from,previous.date_to]] : []), [],
    ['Indicador','Actual',...(previous ? ['Anterior'] : [])]
  ]
  for (const [key,label] of Object.entries(metricLabels)) {
    if (data[key] != null) rows.push([label,metric(data,key),...(previous ? [metric(previous,key)] : [])])
  }
  if (cash) {
    rows.push([], ['Concepto','Fecha y hora','Tipo','Origen','Destino','Importe','Referencia','Operador','Pedido','Saldo'])
    for (const m of cash.movements) {
      rows.push([m.name,formatDatePy(m.time,{dateStyle:'short',timeStyle:'medium'}),m.type,m.source,m.destination,
        m.signed,m.reference,m.operator,m.order,m.balance])
    }
  }
  rows.push([],['Canal','Entregados','Ingresos','Ganancia','Comisiones','Margen'])
  for (const r of data.channels) {
    rows.push([r.name,r.delivered_count,r.revenue,r.operating_profit,r.commissions_generated,percentage(r.margin)])
  }
  rows.push([],['Producto','Unidades','Ingresos','Ganancia','Disponible','Vendidas en 30 días','Margen','Comisiones'])
  for (const r of products) rows.push([r.name,r.units,r.revenue,r.profit,r.stock,r.units_30,percentage(r.margin),r.fee])
  rows.push([],['Revendedor','Entregados','Ingresos','Comisiones'])
  for (const r of data.resellers) rows.push([r.name,r.delivered_count,r.revenue,r.commission])
  rows.push([],['Motivo de cancelación','Pedidos'])
  for (const r of data.cancellation_reasons) rows.push([cancellationLabel(r.reason),r.count])
  return rows
}

export function formatReportRows(rows, csv) {
  const cell = value => {
    const raw = String(value ?? '').replace(/[\r\n\t]+/g,' ')
    const safe = typeof value === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw
    return csv ? '"' + safe.replaceAll('"','""') + '"' : safe
  }
  return rows.map(row=>row.map(cell).join(csv ? ';' : '\t')).join('\r\n')
}
