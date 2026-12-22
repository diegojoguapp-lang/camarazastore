import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { getCurrentProfile, getCurrentSession, isActiveAdmin, isActiveReseller, signOut } from '../lib/roles'
import { contactLink } from '../lib/resellerContact'

export function Login({registerOnly=false}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(location.state?.message || '')
  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const support = contactLink('Hola, no puedo ingresar a mi cuenta de Camaraza Store.')
  const showSignup = !registerOnly && !/^\/(?:admin|delivery|ventas-web|precio-mayorista)(?:[/?]|$)/.test(location.state?.from || '')

  const routeByProfile = useCallback(async () => {
    const profile = await getCurrentProfile()
    if (!profile) {
      await signOut()
      setError('Tu usuario necesita un perfil. Contactá con soporte.')
      return false
    }
    if (!profile.is_active) {
      await signOut()
      setError('Tu cuenta está desactivada. Contactá con soporte.')
      return false
    }
    const target = location.state?.from || ''
    if (location.state?.requireAdmin && !isActiveAdmin(profile)) {
      setError('Esta sección requiere una cuenta administrativa.')
      return false
    }
    if (profile.role === 'driver') { navigate(/^\/delivery(?:\?|$)/.test(target) ? target : '/delivery', {replace:true}); return true }
    if (profile.role === 'cashier') { navigate(target.split('?')[0]==='/ventas-web' ? '/ventas-web' : '/admin/caja', {replace:true}); return true }
    if (profile.role === 'web_sales' || (target === '/ventas-web' && isActiveAdmin(profile))) { navigate('/ventas-web', {replace:true}); return true }
    if (target === '/precio-mayorista' && ['reseller','wholesaler','admin'].includes(profile.role)) { navigate(target,{replace:true}); return true }
    if (profile.role === 'wholesaler') { navigate('/catalogo', {replace:true}); return true }
    if ((isActiveAdmin(profile) || isActiveReseller(profile)) && /^\/(catalogo(?:\?|$)|producto\/|materiales$)/.test(target)) { navigate(target,{replace:true}); return true }
    if (isActiveAdmin(profile)) {
      navigate(target.startsWith('/admin/') ? target : '/admin', {replace:true})
      return true
    }
    if (isActiveReseller(profile)) {
      navigate(target === '/' || /^\/panel(?:[/?]|$)/.test(target) ? target : '/panel', {replace:true})
      return true
    }

    await signOut()
    setError('Tu usuario no tiene un rol válido. Contactá con soporte.')
    return false
  }, [location.state?.from, location.state?.requireAdmin, navigate])

  useEffect(() => {
    let active = true

    async function checkExistingSession() {
      if (!isSupabaseConfigured || location.state?.requireAdmin) {
        setChecking(false)
        return
      }

      try {
        const session = await getCurrentSession()
        if (!active) return
        if (session) await routeByProfile()
      } catch {
        if (active) setError('No se pudo validar tu sesión.')
      } finally {
        if (active) setChecking(false)
      }
    }

    checkExistingSession()
    return () => { active = false }
  }, [location.state?.requireAdmin, routeByProfile])

  const login = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!isSupabaseConfigured) {
      setError('El inicio de sesión no está disponible en esta vista de muestra.')
      return
    }

    setLoading(true)
    const { error: loginError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password
    })

    if (loginError) {
      setLoading(false)
      setError(loginError.code === 'user_banned' || loginError.code === 'email_not_confirmed'
        ? 'El acceso todavía no está habilitado. Si enviaste una solicitud, esperá la confirmación por WhatsApp.'
        : 'El correo o la contraseña son incorrectos.')
      return
    }

    try {
      await routeByProfile()
    } catch {
      await signOut()
      setError('No se pudo validar tu perfil. Contacta con soporte.')
    } finally {
      setLoading(false)
    }
  }

  if (checking) {
    return (
      <div className="page auth-page">
        <div className="auth-card">
          <p>Cargando…</p>
        </div>
      </div>
    )
  }

  return (
    <div className="page auth-page">
      <form className="auth-card" onSubmit={login}>
        <p className="eyebrow">{registerOnly && !location.state?.requireAdmin ? 'Caja · Camaraza' : 'Panel privado'}</p>
        <h1>Iniciar sesión</h1>
        <p>{registerOnly && !location.state?.requireAdmin ? 'Ingresá con tu cuenta de cajero para abrir el turno.' : 'Ingresá con tu cuenta de Camaraza Store.'}</p>
        {notice && <div className="toast" role="status">{notice}</div>}
        {error && <div className="error-box" role="alert">{error}</div>}

        <label>
          Correo electrónico
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="tu@email.com"
            autoComplete="email"
            required
          />
        </label>

        <label>
          Contraseña
          <span className="password-field">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="********"
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </label>

        <button className="primary-button big full" disabled={loading}>
          {loading ? 'Ingresando…' : 'Iniciar sesión'}
        </button>
        {showSignup && <div className="reseller-entry-links">
          <Link className="secondary-button full" to="/ayuda">Videos de ayuda</Link>
          <Link className="secondary-button full" to="/registro">Registrarse</Link>
        </div>}

        {!registerOnly && <><Link className="support-link" to="/recuperar-contrasena">¿Olvidaste tu contraseña?</Link>
        {support ? <a className="support-link" href={support} target="_blank" rel="noreferrer">Contactar con soporte</a> :
          <Link className="support-link" to="/redes">Canales de contacto</Link>}</>}
      </form>
    </div>
  )
}
