export function ActionButton({ warning, children, ...button }) {
  if (!warning) return <button {...button}>{children}</button>
  return (
    <div className="lg-stack lg-alert amber">
      <strong>{children}</strong>
      <small>{warning}</small>
      <button {...button}>Continuar igualmente</button>
    </div>
  )
}
