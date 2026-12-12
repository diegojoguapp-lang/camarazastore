import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Save, ArrowLeft } from 'lucide-react'
import { ResellerPanelLayout } from '../../components/ResellerPanelLayout'
import { getMyBankAccount, saveMyBankAccount } from '../../lib/resellerCommissionsApi'

const emptyForm = {
  bank_name: '',
  bank_alias: '',
  bank_holder: '',
  bank_document: '',
  account_type: ''
}

export function BankAccount() {
  const [form, setForm] = useState(emptyForm)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [retry,setRetry] = useState(0)
  const [failed,setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setLoading(true)
    setFailed(false)
    getMyBankAccount()
      .then((account) => { if (active && account) setForm({ ...emptyForm, ...account }) })
      .catch(() => { if (active) setFailed(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [retry])

  const setField = (field, value) => {
    setMessage('')
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!form.bank_name.trim() || !form.bank_holder.trim()) {
      setError('Banco y titular son obligatorios.')
      return
    }
    try {
      setSaving(true)
      setError('')
      setMessage('')
      const saved = await saveMyBankAccount(form)
      setForm({ ...emptyForm, ...saved })
      setMessage('Cuenta bancaria guardada.')
    } catch (err) {
      setError(err.message || 'No se pudo guardar la cuenta bancaria.')
    } finally {
      setSaving(false)
    }
  }

  return <ResellerPanelLayout><div className="rx-page rx-bank">
    <Link className="back-link" to="/panel/perfil"><ArrowLeft size={16}/> Mi cuenta</Link>
    <header className="rx-header"><div><h1>Cuenta bancaria</h1><p>Acá recibís el pago de tus comisiones.</p></div></header>
    {loading ? <p role="status">Cargando tu cuenta…</p> :
      failed ? <div role="alert" className="error-box">No se pudo consultar tu cuenta. <button onClick={()=>setRetry(n=>n+1)}>Reintentar</button></div> :
      <form className="rx-section rx-form" onSubmit={submit}>
        <div className="rx-pair">
          {[
            ['bank_name','Banco',true], ['account_type','Tipo de cuenta',false],
            ['bank_holder','Nombre del titular',true], ['bank_document','Documento del titular',false],
            ['bank_alias','Alias',false]
          ].map(([key,label,required])=><label key={key}>{label}{!required && ' (opcional)'}
            <input value={form[key] || ''} onChange={event=>setField(key,event.target.value)} required={required} disabled={saving}/>
          </label>)}
        </div>
        {error && <div role="alert" className="error-box">{error}</div>}
        {message && <p role="status">{message}</p>}
        <button className="primary-button" type="submit" disabled={saving}><Save size={18}/> {saving ? 'Guardando…' : 'Guardar cuenta'}</button>
      </form>}
  </div></ResellerPanelLayout>
}
