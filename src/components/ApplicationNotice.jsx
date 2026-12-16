import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const Pending = createContext(false)
export const UpdateApplicationNotice = createContext(() => {})

export function ApplicationNoticeProvider({children}) {
  const [pending,setPending] = useState(false)
  const request = useRef(null)

  const update = useCallback(async count => {
    const version = Symbol()
    request.current = version
    if (typeof count === 'number') {
      setPending(count > 0)
      return
    }
    if (!supabase) return
    try {
      const result = await supabase.from('reseller_applications')
        .select('id',{head:true,count:'exact'}).is('approved_at',null)
      if (version === request.current && !result.error && result.count != null) {
        setPending(result.count > 0)
      }
    } catch {
      // Keep the last confirmed state until the next refresh.
    }
  },[])

  useEffect(()=>{
    function refresh() {
      if (!document.hidden) update()
    }
    refresh()
    const timer = window.setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('focus',refresh)
    return ()=>{
      request.current = null
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('focus',refresh)
    }
  },[update])

  return <UpdateApplicationNotice.Provider value={update}>
    <Pending.Provider value={pending}>{children}</Pending.Provider>
  </UpdateApplicationNotice.Provider>
}

export function ApplicationDot() {
  const pending = useContext(Pending)
  if (!pending) return null
  return <span className="cz-application-dot" role="img" aria-label="Solicitudes pendientes" title="Solicitudes pendientes"/>
}
