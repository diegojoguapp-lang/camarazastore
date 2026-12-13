import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export async function callStore(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'No pudimos completar la operación. Volvé a intentar.')
  return data
}
export const seller = (action, payload = {}) => callStore('seller_space', { action, payload })

// Revalidate when returning from a chat or another tab. Never cache private data across accounts.
export function useResource(load, key = '') {
  const [state, set] = useState({})
  const [version, setVersion] = useState(0)
  const reload = () => setVersion(v => v + 1)
  useEffect(() => {
    let active = true
    const refresh = () => { if (!document.hidden) reload() }
    document.addEventListener('visibilitychange', refresh)
    load(key).then(data => { if (active) set({ key, data }) })
      .catch(err => { if (active) set({ key, error: err.message || 'No pudimos cargar los datos.' }) })
    return () => { active = false; document.removeEventListener('visibilitychange', refresh) }
  }, [load, key, version])
  return { ...(state.key === key ? state : {}), reload, replace: data => set({ key, data }) }
}
