import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleAlert } from 'lucide-react'
import { applicantPhone, sendResellerApplication } from '../lib/resellerApplications'
import { getStorefrontWhatsapp } from '../lib/storefrontApi'
import { contactLink } from '../lib/resellerContact'

const steps=['Tus datos','Tu experiencia','Creá tu cuenta de revendedor']
const initial={name:'',city:'',age:'',whatsapp:'',experienced:'',source:'',motivation:'',channel:'',email:'',password:''}

export function ResellerSignup() {
  const [step,setStep]=useState(0)
  const [form,setForm]=useState(initial)
  const [show,setShow]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const message='Hola, ya envié mi solicitud para ser revendedor de Camaraza. Quisiera consultar sobre mi registro.'
  const [whatsapp,setWhatsapp]=useState(()=>contactLink(message))
  const heading=useRef(null)
  const submitting=useRef(false)
  useEffect(()=>{ heading.current?.focus() },[step])
  useEffect(()=>{
    let active=true
    getStorefrontWhatsapp().then(number=>{
      if(active && /^[1-9]\d{7,14}$/.test(number)) setWhatsapp('https://wa.me/'+number+'?text='+encodeURIComponent(message))
    }).catch(()=>{})
    return ()=>{active=false}
  },[])
  const field=key=>({value:form[key],onChange:e=>setForm(previous=>({...previous,[key]:e.target.value}))})
  async function submit(e) {
    e.preventDefault()
    if(submitting.current) return
    setError('')
    if(step===0 && (form.name.trim().length<2 || form.city.trim().length<2 || !applicantPhone(form.whatsapp))) {
      setError('Revisá tu nombre, ciudad y WhatsApp. Podés escribir 09… o un número con código de país.')
      return
    }
    if(step===1 && !form.motivation.trim()) { setError('Contanos en pocas palabras por qué te gustaría revender.'); return }
    if(step<2) { setStep(step+1); return }
    submitting.current=true
    setBusy(true)
    try {
      await sendResellerApplication({...form,action:'submit',age:Number(form.age),experienced:form.experienced==='sí',whatsapp:applicantPhone(form.whatsapp)})
      setForm(initial); setShow(false); setStep(3)
    } catch(reason) { setError(reason.message) }
    finally { submitting.current=false;setBusy(false) }
  }
  if(step===3) return <div className="page auth-page"><section className="auth-card reseller-signup">
    <h1 ref={heading} tabIndex="-1">Solicitud enviada</h1>
    <p>Administración revisará tu solicitud. Cuando tu cuenta esté aprobada, te avisaremos al WhatsApp que dejaste.</p>
    <p>¿Tenés dudas o querés avisarnos que ya completaste el registro?</p>
    {whatsapp ? <a className="primary-button big full" href={whatsapp} target="_blank" rel="noreferrer">Escribir por WhatsApp</a> : <Link className="secondary-button" to="/redes">Ver canales de contacto</Link>}
    <Link className="support-link" to="/login">Volver a iniciar sesión</Link>
  </section></div>
  return <div className="page auth-page"><form className="auth-card reseller-signup" onSubmit={submit}>
    <span>Paso {step+1} de 3</span><h1 tabIndex="-1" ref={heading}>{steps[step]}</h1>
    {step===0 && <>
      <label>Nombre y apellido<input {...field('name')} autoComplete="name" required minLength={2} maxLength={100}/></label>
      <label>Ciudad<input {...field('city')} autoComplete="address-level2" required minLength={2} maxLength={100}/></label>
      <label>Edad<input {...field('age')} type="number" inputMode="numeric" min="1" max="120" required/></label>
      <div>
        <label>Número de WhatsApp
          <input {...field('whatsapp')} type="tel" autoComplete="tel" maxLength={30} placeholder="Ej.: 0981 123 456" aria-describedby="signup-whatsapp-hint" required/>
        </label>
        <p className="signup-whatsapp-hint" id="signup-whatsapp-hint">
          <CircleAlert size={18} aria-hidden="true"/>
          <span><strong>¿El número es correcto?</strong> Te avisaremos por WhatsApp cuando aprobemos tu cuenta.</span>
        </p>
      </div>
    </>}
    {step===1 && <>
      <fieldset><legend>¿Ya vendiste productos por comisión?</legend>
        {['Sí','No'].map(answer=><label key={answer}><input type="radio" name="experiencia" required checked={form.experienced===answer.toLowerCase()} value={answer.toLowerCase()} onChange={field('experienced').onChange}/>{answer}</label>)}
      </fieldset>
      <label>¿Cómo conociste Camaraza Reventa?<select {...field('source')} required><option value="">Elegí una opción</option>
        {['Facebook o Instagram','TikTok','Recomendación','Otro'].map(s=><option key={s} value={s}>{s==='Facebook o Instagram'?'Publicidad en Facebook o Instagram':s}</option>)}
      </select></label>
      <label>¿Por qué querés trabajar con nosotros?<textarea {...field('motivation')} rows={2} required maxLength={400}/></label>
      <label>¿Dónde pensás vender? (opcional)<select {...field('channel')}><option value="">Elegí una opción</option>
        {['WhatsApp','Redes sociales','En persona','Todavía no sé'].map(s=><option key={s}>{s}</option>)}
      </select></label>
    </>}
    {step===2 && <>
      <label>Correo electrónico<input {...field('email')} type="email" autoComplete="email" maxLength={254} required/></label>
      <label>Contraseña<input {...field('password')} type={show?'text':'password'} autoComplete="new-password" minLength={8} required aria-describedby="signup-password-hint"/></label>
      <small id="signup-password-hint">Usá al menos 8 caracteres.</small>
      <button type="button" className="desk-text-action" aria-pressed={show} onClick={()=>setShow(!show)}>{show?'Ocultar contraseña':'Mostrar contraseña'}</button>
      <p>Vas a poder ingresar cuando Administración apruebe tu cuenta.</p>
    </>}
    {error && <p className="error-box" role="alert">{error}</p>}
    <button type="submit" className="primary-button big full" disabled={busy}>{busy?'Enviando…':step===2?'Enviar solicitud':'Siguiente'}</button>
    {step>0 ? <button type="button" disabled={busy} className="secondary-button" onClick={()=>{setError('');setStep(step-1)}}>Volver</button> : <Link className="support-link" to="/login">Ya tengo una cuenta</Link>}
  </form></div>
}
