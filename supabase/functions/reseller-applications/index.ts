import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8'
import { getCorsHeaders, isCorsOriginAllowed } from '../_shared/cors.ts'

const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const client = createClient(Deno.env.get('SUPABASE_URL')!, secret, {
  auth: { persistSession: false, autoRefreshToken: false }
})
const sources = ['Facebook o Instagram', 'TikTok', 'Recomendación', 'Otro']
const channels = ['', 'WhatsApp', 'Redes sociales', 'En persona', 'Todavía no sé']
const clean = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const validText = (s: string, min: number, max: number) => s.length >= min && s.length <= max
const bytes = new TextEncoder()
const rateKey = crypto.subtle.importKey('raw', bytes.encode(secret), {name:'HMAC',hash:'SHA-256'}, false, ['sign'])

Deno.serve(async req => {
  const origin = req.headers.get('origin')
  const headers = getCorsHeaders(req)
  const commercial = origin === 'https://camarazareventa.com' || origin === 'https://www.camarazareventa.com'
  if (commercial) headers['Access-Control-Allow-Origin'] = origin!
  headers['Cache-Control'] = 'no-store'
  const reply = (body: object, status = 200) => Response.json(body, { status, headers })
  if (!commercial && !isCorsOriginAllowed(req)) return reply({error:'Origen no permitido.'},403)
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers})
  if (req.method !== 'POST') return reply({error:'Método inválido.'},405)
  if (Number(req.headers.get('content-length')) > 8192) return reply({error:'Solicitud demasiado larga.'},413)
  const raw = await req.text()
  if (raw.length > 8192) return reply({error:'Solicitud demasiado larga.'},413)
  let body
  try { body=JSON.parse(raw) } catch { return reply({error:'Solicitud inválida.'},400) }
  if (!body || typeof body !== 'object') return reply({error:'Solicitud inválida.'},400)

  if (body.action === 'approve') {
    const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return reply({error:'Se requiere iniciar sesión.'},401)
    const {data:{user},error:authError} = await client.auth.getUser(token)
    if (authError || !user) return reply({error:'Se requiere iniciar sesión.'},401)
    const {data:admin} = await client.from('profiles').select('id').eq('id',user.id).eq('role','admin').eq('is_active',true).maybeSingle()
    if (!admin) return reply({error:'Se requiere una cuenta administrativa.'},403)
    const {data:app,error} = await client.from('reseller_applications').select('id,approved_at').eq('id',body.id).maybeSingle()
    if (error || !app) return reply({error:'No se encontró la solicitud.'},404)
    if (app.approved_at) return reply({approved:true})
    const {error:reviewError} = await client.auth.admin.updateUserById(app.id,{
      ban_duration:'none', email_confirm:true, app_metadata:{camaraza_intake:'approved',camaraza_reviewer:user.id}
    })
    if (reviewError) return reply({error:'No se pudo aprobar la solicitud. Volvé a intentarlo.'},503)
    return reply({approved:true})
  }

  if (body.action !== 'submit') return reply({error:'Acción inválida.'},400)
  const name=clean(body.name), city=clean(body.city), whatsapp=clean(body.whatsapp), age=body.age
  const experienced=body.experienced, source=clean(body.source), motivation=clean(body.motivation), channel=clean(body.channel)
  const email=clean(body.email).toLowerCase(), password=body.password
  if (!validText(name,2,100) || !validText(city,2,100) || !Number.isInteger(age) || age<1 || age>120 ||
      !/^[1-9]\d{7,14}$/.test(whatsapp) || typeof experienced !== 'boolean' || !sources.includes(source) ||
      !validText(motivation,1,400) || !channels.includes(channel) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length>254 || typeof password!=='string' || password.length<8 || bytes.encode(password).length>72) {
    return reply({error:'Revisá tus datos. Usá una contraseña de al menos 8 caracteres y hasta 72 bytes.'},400)
  }
  const ip = req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'unknown'
  const signature = await crypto.subtle.sign('HMAC', await rateKey, bytes.encode('signup:'+ip))
  const key = Array.from(new Uint8Array(signature), b=>b.toString(16).padStart(2,'0')).join('')
  const {data:allowed,error:limitError}=await client.rpc('take_reseller_signup_slot',{p_key:key})
  if (limitError) return reply({error:'El registro no está disponible. Volvé a intentar.'},503)
  if (!allowed) return reply({error:'Hubo varios intentos. Volvé a probar más tarde.'},429)
  const {error}=await client.auth.admin.createUser({
    email,password,ban_duration:'876000h',email_confirm:false,
    app_metadata:{camaraza_intake:'pending'},
    user_metadata:{application:{name,city,age,whatsapp,experienced,source,motivation,channel}}
  })
  if (error && !['email_exists','user_already_exists'].includes(error.code || '')) {
    if(error.code==='weak_password') return reply({error:'Elegí una contraseña más fuerte.'},400)
    return reply({error:'No se pudo recibir la solicitud. Volvé a intentarlo.'},503)
  }
  // Repeated submissions never replace credentials or reveal existing accounts.
  return reply({received:true})
})
