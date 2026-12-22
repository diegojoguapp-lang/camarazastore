import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { done } from './model'

// Preserve the original sales workflow until the delivery desk takes over an order.
export function useManagedDelivery(sale) {
  const [managed, setManaged] = useState(null)
  const id = sale && sale.fulfillment_type !== 'pickup' && !done({ state: sale.status }) ? sale.id : null
  useEffect(() => {
    let active = true
    setManaged(null)
    if (id)
      Promise.resolve(supabase.rpc('delivery_board', { p_sale: id }))
        .then(({ data }) => {
          if (active && data?.jobs?.[0]?.managed) setManaged(id)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [id])
  return !!id && managed === id
}
