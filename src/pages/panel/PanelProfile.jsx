import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookOpen, Grid2X2, HelpCircle, KeyRound, LogOut, MessageCircle, ShieldCheck, WalletCards } from 'lucide-react'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { ActivityListItem, CompactPageHeader, SettingsRow } from '../../components/ResellerUX'
import { getCurrentProfile, signOut, updateCurrentPassword } from '../../lib/roles'
import { getMyBankAccount } from '../../lib/resellerCommissionsApi'
import { getMyActivity } from '../../lib/resellerExperienceApi'
import { formatDatePy } from '../../lib/dateUtils'
import { contactLink } from '../../lib/resellerContact'

export function PanelProfile() {
  const navigate = useNavigate()
  const support = contactLink('Hola, necesito ayuda con mi cuenta de reventa.')
  const [profile, setProfile] = useState(null)
  const [account, setAccount] = useState(null)
  const [activity, setActivity] = useState([])
  const [accountError, setAccountError] = useState(false)
  const [activityError, setActivityError] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    try {
      setLoading(true)
      setError('')
      const [profileData, accountData, activityRows] = await Promise.allSettled([
        getCurrentProfile(),
        getMyBankAccount(),
        getMyActivity(8)
      ])
      if (!profileData.value) throw new Error()
      setProfile(profileData.value)
      setAccount(accountData.value)
      setAccountError(accountData.status === 'rejected')
      setActivity(activityRows.value || [])
      setActivityError(activityRows.status === 'rejected')
    } catch {
      setError('No se pudo cargar tu cuenta.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const logout = async () => {
    await signOut()
    navigate('/login')
  }

  const submitPassword = async (event) => {
    event.preventDefault()
    if (password.length < 8) {
      setError('La contraseña nueva debe tener mínimo 8 caracteres.')
      return
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.')
      return
    }
    try {
      setSaving(true)
      setError('')
      setMessage('')
      await updateCurrentPassword(password)
      setPassword('')
      setConfirmPassword('')
      setShowPassword(false)
      setMessage('Contraseña actualizada.')
    } catch (err) {
      setError(err.message || 'No se pudo actualizar la contraseña.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <ResellerPanelLayout>
      <div className="rx-page">
        <CompactPageHeader profile={profile} title="Mi cuenta" subtitle={profile?.full_name} />
        {error && !showPassword && <div className="error-box" role="alert">{error} {!profile && <button onClick={load}>Reintentar</button>}</div>}
        {message && <p role="status">{message}</p>}
        {loading && <div className="rx-skeleton-list"><span /><span /><span /></div>}

        {!loading && profile && (
          <div className="rx-pair"><div className="rx-stack">
            <section className="rx-settings-group">
              <h2>Datos personales</h2>
              <div className="rx-info-list">
                <div><span>Nombre</span><strong>{profile?.full_name || '-'}</strong></div>
                <div><span>Código</span><strong>{profile?.reseller_code || '-'}</strong></div>
                <div><span>Correo</span><strong>{profile?.email || '-'}</strong></div>
                <div><span>WhatsApp</span><strong>{profile?.phone || '-'}</strong></div>
                <div><span>Ciudad</span><strong>{profile?.city || '-'}</strong></div>
                <div><span>Ingreso</span><strong>{formatDatePy(profile?.created_at)}</strong></div>
              </div>
            </section>

            <section className="rx-settings-group">
              <h2>Datos bancarios</h2>
              <SettingsRow icon={WalletCards} label={accountError ? 'Consultar cuenta bancaria' : account?.bank_name || 'Cuenta bancaria pendiente'} detail={account?.bank_alias ? `Alias ${String(account.bank_alias).slice(0, 4)}***` : 'Editar datos bancarios'} to="/panel/cuenta-bancaria" />
            </section>

            <section className="rx-settings-group">
              <h2>Seguridad</h2>
              <SettingsRow icon={KeyRound} label={showPassword ? 'Cancelar cambio' : 'Cambiar contraseña'} onClick={() => {
                setShowPassword(!showPassword)
                setMessage('')
                setError('')
                setPassword('')
                setConfirmPassword('')
              }} />
              {showPassword && (
                <form className="rx-form" onSubmit={submitPassword}>
                  <label>Nueva contraseña<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength="8" required /></label>
                  <label>Confirmar contraseña<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength="8" required /></label>
                  {error && <p role="alert" className="error-box">{error}</p>}
                  <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar contraseña'}</button>
                </form>
              )}
              <SettingsRow icon={ShieldCheck} label="Estado de cuenta" detail={profile?.is_active ? 'Cuenta activa' : 'Cuenta suspendida'} />
              <SettingsRow icon={LogOut} label="Cerrar sesión" detail="Salir de este dispositivo" onClick={logout} danger />
            </section>

          </div><div className="rx-stack">
            <section className="rx-settings-group">
              <h2>Actividad reciente</h2>
              <div className="rx-activity-list">
                {activity.map((item) => <ActivityListItem key={item.activity_id || item.id} item={item} />)}
                {activityError ? <p role="alert">No se pudo cargar la actividad. <button onClick={load}>Reintentar</button></p>
                  : !activity.length && <div className="rx-empty">Tu actividad aparecerá acá cuando tengas ventas, pagos o logros.</div>}
              </div>
            </section>

            <section className="rx-settings-group">
              <h2>Ayuda y accesos</h2>
              <SettingsRow icon={Grid2X2} label="Ver catálogo" to="/catalogo" />
              <SettingsRow icon={HelpCircle} label="Videos de ayuda" to="/ayuda" />
              <SettingsRow icon={BookOpen} label="Reglas" to="/reglas" />
              <SettingsRow icon={MessageCircle} label={support ? 'Consultar por WhatsApp' : 'Redes sociales'} to={support || '/redes'} />
            </section>
          </div></div>
        )}
      </div>
    </ResellerPanelLayout>
  )
}
