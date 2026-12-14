import { supabase } from './supabase'
import { getCurrentSession } from './roles'
import { allPages } from './recordSearch'

// Publication preserves the draft UUID, including its count history.
const storageKey = user => 'cam-count-v1:' + user

export function newRound(user) {
  const id = crypto.randomUUID()
  try { localStorage.setItem(storageKey(user), id) } catch { /* The counts remain on the server. */ }
  return id
}

async function currentRound(user) {
  let saved
  try { saved = localStorage.getItem(storageKey(user)) } catch { /* Recover from the last count. */ }
  if (/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(saved)) return saved
  const { data, error } = await supabase.from('inventory_counts').select('round_id')
    .eq('counted_by', user).order('created_at', { ascending: false }).limit(1)
  if (error) throw error
  if (!data.length) return newRound(user)
  try { localStorage.setItem(storageKey(user), data[0].round_id) } catch { /* Optional cache */ }
  return data[0].round_id
}

export async function loadCount() {
  const user = (await getCurrentSession())?.user?.id
  if (!user) throw new Error('Volvé a iniciar sesión para contar.')
  const round = await currentRound(user)
  const [products, details, drafts, suppliers, counts] = await Promise.all([
    allPages(supabase.from('products').select('id,name,brand,model,barcode,main_image_url,stock_quantity,reserved_stock_quantity').order('id')),
    allPages(supabase.from('product_admin_details').select('product_id,sku,supplier_id,inventory_hidden,track_inventory').order('product_id')),
    allPages(supabase.from('product_drafts').select('id,name,brand,model,sku,supplier_id,barcode,image_url,opening_stock,revision').order('id')),
    allPages(supabase.from('suppliers').select('id,name').order('name').order('id')),
    allPages(supabase.from('inventory_counts').select('item_id,stock_after,created_at')
      .eq('counted_by', user).eq('round_id', round).order('created_at').order('id'))
  ])
  const byId = new Map(details.map(row => [row.product_id, row]))
  const supplierNames = new Map(suppliers.map(row => [row.id, row.name]))
  function item(row, draft) {
    const info = draft ? row : byId.get(row.id)
    if (info?.inventory_hidden || info?.track_inventory === false) return null
    const supplier = supplierNames.get(info?.supplier_id)
    return {
      id: row.id, draft, revision: row.revision ?? null,
      name: row.name, sku: info?.sku, barcode: row.barcode, supplier,
      supplierId: info?.supplier_id || 'none', image: draft ? row.image_url : row.main_image_url,
      stock: draft ? row.opening_stock : row.stock_quantity, reserved: row.reserved_stock_quantity ?? 0,
      search: [row.name, info?.sku, row.model, row.brand, row.barcode, supplier].join(' ')
    }
  }
  const published = new Set(products.map(p => p.id))
  const items = [...products.map(p => item(p, false)), ...drafts.filter(d => !published.has(d.id)).map(d => item(d, true))]
    .filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
  const marks = Object.fromEntries(counts.map(c => [c.item_id, { total: c.stock_after, time: c.created_at }]))
  return { user, round, items, suppliers, marks }
}

export async function recordCount(row, total, round, requestId) {
  const { data, error } = await supabase.rpc('admin_record_stock_count', {
    p_id: requestId, p_round_id: round, p_item_id: row.id, p_is_draft: row.draft,
    p_total: total, p_expected: row.stock, p_revision: row.revision
  })
  if (error) throw error
  if (data?.stock !== total || !data.created_at) throw new Error('Sin confirmación del conteo.')
  return data
}

export async function countHistory(row) {
  const { data, error } = await supabase.from('inventory_counts')
    .select('stock_before,stock_after,created_at').eq('item_id', row.id)
    .order('created_at', { ascending: false }).limit(10)
  if (error) throw error
  return data
}
