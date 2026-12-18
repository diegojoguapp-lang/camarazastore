import { supabase } from './supabase'
import { matchesWords } from './recordSearch'
import { saleCode } from './businessOperations'

export async function registerRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data
}

export function findRegisterProducts(args) {
  if (args.p_channel !== 'reseller') return registerRpc('pos_find_with_photo', args)
  const { p_session, p_term, p_scan } = args
  return registerRpc('pos_resale_products', { p_session, p_term, p_scan })
}

export function filterPickups(rows, query, phoneNumbers, onlyResale) {
  const term=query.trim()
  return rows.filter(row => {
    if (onlyResale && row.kind!=='RE') return false
    if (!term) return true
    if (phoneNumbers?.has(String(row.number))) return true
    if (/^(?:ped-?)?\d+$/i.test(term)) return String(row.number).includes(term.replace(/^ped-?/i,'').replace(/^0+(?=\d)/,''))
    return matchesWords([row.customer,saleCode({sale_number:row.number}),row.product,row.reseller,row.seller_code].join(' '),term)
  })
}
