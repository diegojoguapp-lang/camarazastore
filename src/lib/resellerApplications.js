import { supabase } from './supabase'
import { customerWhatsApp } from './operationDates'

export function applicantPhone(value) {
  const raw=String(value || '').trim()
  if (!/^[+\d][\d\s()-]*$/.test(raw)) return ''
  const local=customerWhatsApp(raw)
  if (local) return local.slice('https://wa.me/'.length)
  const digits=raw.replace(/\D/g,'').replace(/^00/,'')
  return /^(\+|00)/.test(raw) && /^[1-9]\d{7,14}$/.test(digits) ? digits : ''
}

export async function sendResellerApplication(body) {
  if (!supabase) throw new Error('El servicio no está disponible. Volvé a intentar más tarde.')
  const {data,error}=await supabase.functions.invoke('reseller-applications',{body})
  if (error) {
    const response=await error.context?.json?.().catch(()=>null)
    throw new Error(response?.error || 'No pudimos confirmar el envío. Revisá tu conexión y volvé a intentar.')
  }
  if (body.action==='approve' ? !data?.approved : !data?.received) throw new Error('No se pudo confirmar la operación.')
}
