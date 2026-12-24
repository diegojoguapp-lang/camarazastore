// A stored payment is never part of the next movement. Only an explicit action
// can add money to the register or return it to the customer.
export function saleAmounts(form) {
  const subtotal = form.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_sale_price), 0)
  const total = subtotal - Number(form.discount) + Number(form.fee)
  const inactive = form.commercial === 'cancelled' || form.logistics === 'returned'
  const due = (inactive ? 0 : total) - form.paid
  const charge = form.action === 'both' || form.action === 'collect'
  const refund = form.action === 'refund'
  const amount = charge ? Number(form.amount ?? Math.max(0, due)) : refund ? -Number(form.amount) : 0
  const balance = due - amount
  const paid = form.paid + amount
  let financial = paid ? 'Pago parcial' : 'Pendiente de pago'
  if (!balance && (paid || (!inactive && form.items.length))) financial = 'Pagado'
  if (inactive && !paid) financial = 'Sin saldo'
  if (balance < 0) financial = 'Saldo a favor'
  if (!paid && (form.paid || form.refunded)) financial = 'Reembolsado'
  return { subtotal, total, due, amount, charge, refund, balance, paid, financial, inactive }
}

export function paymentAccounts(data, method) {
  return (data.accounts || []).filter(a => a.account_type === (method === 'cash' ? 'cash' : 'bank'))
}

export function accountId(data, method, preferred) {
  const accounts = paymentAccounts(data, method)
  const fallback = method === 'cash' ? data.cash_id : data.bank_id
  return [preferred, fallback].find(id => accounts.some(a => a.id === id)) || (accounts.length === 1 ? accounts[0].id : '')
}

export function actionFields(form, action) {
  const deliver = action === 'both' || action === 'deliver'
  const refund = action === 'refund'
  return {
    action, transferConfirmed: false, cash_tendered_amount: '',
    amount: refund ? Math.max(0, -saleAmounts(form).due) || '' : null,
    commercial: deliver ? 'sold' : form.priorCommercial,
    logistics: deliver ? 'delivered' : form.priorLogistics,
  }
}

// Some older orders predate sale_items and only store the whole product total.
// Keep both units and guaraníes exact even when the total isn't divisible.
function legacyItems(sale) {
  const quantity = Math.max(1, Number(sale.quantity) || 1)
  const price = Number(sale.product_sale_price)
  const base = Math.floor(price / quantity)
  const extra = price % quantity
  const line = { product_id: sale.product_id, product_name_snapshot: sale.product_name_snapshot }
  const rows = [{...line, quantity: quantity - extra, unit_sale_price: base}]
  if (extra) rows.push({...line, quantity: extra, unit_sale_price: base + 1})
  return rows
}

export function initialForm(data, mode, defaults = {}) {
  const s = data.sale || {}
  const method = defaults.method || defaults.payment_method || s.payment_method || 'cash'
  const priorCommercial = s.commercial || 'sold'
  const priorLogistics = s.logistics || 'unprepared'
  const lines = s.items?.length ? s.items : s.product_id ? legacyItems(s) : defaults.items || []
  const form = {
    id: s.id || null, version: s.version, priorCommercial, priorLogistics,
    commercial: priorCommercial, logistics: priorLogistics,
    items: lines.map(i => ({id: i.id, product_id: i.product_id, quantity: Number(i.quantity),
      unit_sale_price: Number(i.unit_sale_price), name: i.product_name_snapshot, sku: i.product_sku_snapshot})),
    discount: Number(s.discount || 0), fee: Number(s.delivery_charged || 0),
    day: s.operation_date || defaults.operation_date || data.today, name: s.customer_name_snapshot || defaults.customer_name || '',
    phone: s.customer_phone_snapshot || '', city: s.delivery_city || '', address: s.delivery_address || '',
    district: s.delivery_neighborhood || '', map: s.delivery_map_url || '', reference: s.delivery_reference || '',
    schedule: s.delivery_schedule || '', slot: s.slot || '', service: s.service || 'pickup',
    driver_id: s.driver_id || '', reseller_id: s.reseller_id || '', commission: Number(s.reseller_commission || 0),
    admin_notes: s.admin_notes || '', method, payer: defaults.payer ?? defaults.holder ?? s.payer ?? '',
    account_id: accountId(data, method, defaults.account_id || defaults.financial_account_id || s.financial_account_id),
    paid: Number(s.paid || 0), refunded: s.financial === 'refunded',
    invoice: Boolean(defaults.invoice || s.invoice), prepareInvoice: Boolean(defaults.prepareInvoice ?? defaults.invoice),
  }
  let action = defaults.action || (mode === 'quick' ? 'both' : mode === 'collect' ? 'collect' : 'save')
  const { inactive, due } = saleAmounts(form)
  if (inactive && action !== 'refund') action = 'save'
  else if (!defaults.action && mode === 'collect' && due <= 0) action = priorLogistics === 'delivered' ? 'save' : 'deliver'
  Object.assign(form, actionFields(form, action))
  form.amount = defaults.payment_amount ?? defaults.amount ?? form.amount
  const { amount, total } = saleAmounts(form)
  const sameTotal = defaults.expected_total == null || Number(defaults.expected_total) === total
  form.cash_tendered_amount = sameTotal ? defaults.cash_tendered_amount ?? '' : ''
  const expectedAccount = defaults.account_id || defaults.financial_account_id
  form.transferConfirmed = method === 'transfer' && sameTotal && amount > 0 && !!form.account_id &&
    (!expectedAccount || expectedAccount === form.account_id) &&
    Number(defaults.confirmed_amount ?? defaults.expected_total) === amount &&
    Boolean(defaults.transfer_confirmed ?? defaults.transferConfirmed)
  return form
}

export function patchForm(form, changes) {
  const next = { ...form, ...changes }
  if (['items', 'fee', 'discount', 'amount', 'payer', 'method', 'account_id', 'commercial', 'logistics'].some(key => key in changes)) {
    next.transferConfirmed = false
  }
  if ('commercial' in changes && !('action' in changes)) next.priorCommercial = next.commercial
  if ('logistics' in changes && !('action' in changes)) next.priorLogistics = next.logistics
  if (next.commercial === 'cancelled' || next.logistics === 'returned') {
    next.prepareInvoice = false
    next.driver_id = ''
    if (next.logistics !== 'returned') next.logistics = next.priorLogistics = 'unprepared'
    if (next.action !== 'refund') {
      next.action = 'save'
      next.amount = null
      next.transferConfirmed = false
    }
  }
  return next
}

export function salePayload(form, override = false) {
  const { amount, subtotal, due, charge, refund, inactive } = saleAmounts(form)
  if (!form.items.length) throw new Error('Agregá al menos un producto.')
  if (form.items.some(i => !i.product_id || !Number.isSafeInteger(Number(i.quantity)) || Number(i.quantity) < 1 ||
    i.unit_sale_price === '' || !Number.isSafeInteger(Number(i.unit_sale_price)) || Number(i.unit_sale_price) < 0)) {
    throw new Error('Revisá los productos, las cantidades y los precios.')
  }
  if (!form.day) throw new Error('Elegí la fecha de la operación.')
  if (inactive && !['save', 'refund'].includes(form.action)) throw new Error('Recuperá el pedido antes de cobrar o entregar.')
  if (Number(form.discount) > subtotal) throw new Error('El descuento supera el importe de los productos.')
  if (charge && (!Number.isSafeInteger(amount) || amount <= 0 || amount > due)) throw new Error(due <= 0
    ? 'No queda saldo para cobrar. Elegí guardar o entregar sin cobrar.'
    : 'Ingresá un importe mayor a cero que no supere el saldo.')
  if (refund && (!Number.isSafeInteger(amount) || amount >= 0 || -amount > form.paid)) throw new Error('Ingresá el reintegro real, hasta el monto ya cobrado.')
  if (amount && !form.account_id) throw new Error('Elegí la cuenta del movimiento.')
  if ((refund || (amount && form.method === 'transfer')) && !form.transferConfirmed) {
    throw new Error(refund ? 'Confirmá que realizaste la devolución al cliente.' :
      'Verificá la transferencia en la cuenta o elegí guardar sin cobrar.')
  }
  const tender = amount > 0 && form.method === 'cash' && form.cash_tendered_amount !== '' ? Number(form.cash_tendered_amount) : null
  if (tender !== null && tender < amount) throw new Error('El efectivo recibido no alcanza. Para un pago parcial, ajustá el importe a cobrar.')
  return {
    id: form.id, version: form.version, action: form.action, override,
    items: form.items.map(item => ({id: item.id, product_id: item.product_id, quantity: Number(item.quantity), unit_sale_price: Number(item.unit_sale_price)})),
    discount: Number(form.discount), fee: Number(form.fee), day: form.day,
    name: form.name, phone: form.phone, city: form.city, address: form.address, district: form.district,
    map: form.map, reference: form.reference, schedule: form.schedule, slot: form.slot || null,
    service: form.service, driver_id: !inactive && ['delivery','express'].includes(form.service) ? form.driver_id || null : null,
    reseller_id: form.reseller_id || null,
    commission: form.reseller_id ? Number(form.commission) : 0, admin_notes: form.admin_notes,
    method: form.method, account_id: form.account_id || null, amount, cash_tendered_amount: tender,
    transferConfirmed: Boolean(amount && (refund || form.method === 'transfer') && form.transferConfirmed),
    payer: form.payer, invoice: form.invoice,
    commercial: form.commercial, logistics: form.logistics,
  }
}
