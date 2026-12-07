import { CommercialAccounts } from './CommercialAccounts'
import { useState } from 'react'
import { Eye, EyeOff, KeyRound } from 'lucide-react'
import { AdminPageHeader } from '../../components/AdminUX'
import { updateCurrentPassword } from '../../lib/roles'

export function AdminSecurity() {
  const [personal,setPersonal] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')

    if (password.length < 8) {
      setError('La nueva contraseña debe tener minimo 8 caracteres.')
      return
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.')
      return
    }

    try {
      setSaving(true)
      await updateCurrentPassword(password)
      setPassword('')
      setConfirmPassword('')
      setMessage('Tu contraseña fue actualizada correctamente.')
    } catch (err) {
      setError(err.message || 'No se pudo actualizar la contraseña.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="admin-page ax-page">
      <AdminPageHeader
        eyebrow="Sistema"
        title="Cuentas y accesos"
      />

      <nav className="desk-tabs" aria-label="Seguridad"><button aria-pressed={!personal} onClick={()=>setPersonal(false)}>Usuarios y permisos</button><button aria-pressed={personal} onClick={()=>setPersonal(true)}>Mi cuenta</button></nav>
      {!personal ? <CommercialAccounts /> :
      <form className="ax-panel ax-settings-panel security-form" onSubmit={submit}>
        <div className="ax-section-title">
          <KeyRound size={18} />
          <div>
            <h2>Cambiar mi contraseña</h2>
            <p>Esta accion cambia solamente tu propia contraseña de acceso.</p>
          </div>
        </div>
        {message && <div className="toast">{message}</div>}
        {error && <div className="error-box">{error}</div>}

        <div className="form-grid">
          <label>
            Nueva contraseña
            <span className="password-field">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength="8"
                autoComplete="new-password"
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

          <label>
            Confirmar nueva contraseña
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              minLength="8"
              autoComplete="new-password"
              required
            />
          </label>
        </div>

        <button className="primary-button big" type="submit" disabled={saving}>
          {saving ? 'Guardando...' : 'Cambiar contraseña'}
        </button>
      </form>}
    </div>
  )
}
