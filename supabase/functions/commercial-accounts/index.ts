import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8'
import { getCorsHeaders, isCorsOriginAllowed } from '../_shared/cors.ts'

const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false }
})

Deno.serve(async req => {
  const origin = req.headers.get('origin')
  const headers = getCorsHeaders(req)
  const commercial = origin === 'https://camarazareventa.com' || origin === 'https://www.camarazareventa.com'
  if (commercial) headers['Access-Control-Allow-Origin'] = origin!
  const reply = (body: object, status = 200) => Response.json(body, { status, headers })
  if (!commercial && !isCorsOriginAllowed(req)) return reply({ error: 'Origen inválido.' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'Método inválido.' }, 405)
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return reply({ error: 'Ingresá con tu cuenta.' }, 401)
  const { data: { user } } = await client.auth.getUser(token)
  if (!user) return reply({ error: 'Sesión inválida.' }, 401)
  const { data: actor } = await client.from('profiles').select('role,is_active').eq('id',user.id).maybeSingle()
  if (actor?.role !== 'admin' || !actor.is_active) return reply({ error: 'Requiere administrador activo.' }, 403)
  const data = await req.json().catch(() => null)
  if (!data) return reply({ error: 'Datos inválidos.' }, 400)
  const fail = (msg: string) => reply({ error: msg }, 400)
  if (data.action === 'password') {
    if (typeof data.password !== 'string' || data.password.length < 8) return fail('Ingresá al menos ocho caracteres.')
    const { data: target } = await client.from('profiles').select('id').eq('id',data.id).maybeSingle()
    if (!target) return fail('Cuenta inexistente.')
    const { error } = await client.auth.admin.updateUserById(target.id, { password: data.password })
    return error ? fail('No se pudo cambiar la contraseña.') : reply({ ok: true })
  }
  if (!['create','edit'].includes(data.action)) return fail('Operación inválida.')
  const name = String(data.name || '').trim()
  if (!name || !['driver','cashier','web_sales','wholesaler','reseller','admin'].includes(data.role)) return fail('Revisá el nombre y el perfil.')
  const team = String(data.team ?? 'Ventas web').trim().toLowerCase()
  if (data.action === 'create' && data.role === 'web_sales' && (!team || team.length > 60)) return fail('Ingresá el nombre del equipo.')
  const phone = String(data.phone || '').replace(/\D/g,'').replace(/^(?:595|0)?(?=9\d{8}$)/,'595')
  if (data.role === 'driver' && !/^5959\d{8}$/.test(phone)) return fail('Revisá el WhatsApp del repartidor.')
  const driver = data.role === 'driver' ? { phone } : {}
  const cash = data.role === 'cashier' ? data.account : null
  if (data.role === 'cashier') {
    const { data: valid } = await client.from('financial_accounts').select('id').eq('id',cash).eq('is_active',true).eq('is_cash_account',true).maybeSingle()
    if (!valid) return fail('Seleccioná una caja de efectivo activa.')
  }
  if (data.action === 'edit') {
    if (typeof data.active !== 'boolean') return fail('Estado inválido.')
    const { data: old } = await client.from('profiles').select('id,role,is_active,cash_account_id').eq('id',data.id).maybeSingle()
    if (!old || old.role !== data.role) return fail('El perfil debe coincidir con la cuenta.')
    if (old.id === user.id && !data.active) return fail('Tu cuenta debe permanecer activa.')
    if (old.role === 'cashier' && (!data.active || old.cash_account_id !== cash)) {
      const { count, error } = await client.from('cash_sessions').select('id',{count:'exact',head:true}).eq('opened_by',old.id).eq('status','open')
      if (error || count) return fail('Cerrá el turno antes de modificar el acceso.')
    }
    // Older reseller accounts may also carry a ban from the previous admin screen.
    if (data.active && !old.is_active) {
      const { error } = await client.auth.admin.updateUserById(old.id, { ban_duration: 'none' })
      if (error) return fail('No se pudo reactivar el acceso.')
    }
    const { error } = await client.from('profiles').update({...driver,full_name:name,is_active:data.active,cash_account_id:cash}).eq('id',old.id)
    return error ? fail('No se pudo actualizar la cuenta.') : reply({ ok:true })
  }
  const email = String(data.email || '').trim().toLowerCase()
  if (!email || typeof data.password !== 'string' || data.password.length < 8) return fail('Revisá el correo y la contraseña.')
  let code = null
  if (data.role === 'reseller') {
    const { data: next, error } = await client.rpc('next_reseller_code')
    if (error || !next) return fail('No se pudo asignar un código.')
    code = next
  }
  const { data: auth, error } = await client.auth.admin.createUser({email,password:data.password,email_confirm:true,
    ...(data.role === 'web_sales' ? { app_metadata: { sales_team: team } } : {})})
  if (error || !auth.user) return fail('No se pudo crear el acceso. Revisá si el correo ya existe.')
  const { error: profileError } = await client.from('profiles').insert({...driver,id:auth.user.id,email,full_name:name,role:data.role,reseller_code:code,cash_account_id:cash,is_active:true,created_by:user.id})
  if (profileError) {
    await client.auth.admin.deleteUser(auth.user.id)
    return fail('No se pudo registrar el perfil.')
  }
  return reply({ok:true})
})
