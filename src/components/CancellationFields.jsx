import { cancellationReasons } from '../lib/businessOperations'

export function CancellationFields({ reason, onChange, children }) {
  return <label>Motivo de cancelación
    <select required value={reason} onChange={(event) => onChange(event.target.value)}>
      <option value="">Seleccionar motivo</option>
      {children}
      {cancellationReasons.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
    </select>
  </label>
}
