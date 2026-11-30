import { useEffect, useState } from 'react'

export function FullscreenButton() {
  const [active, setActive] = useState(Boolean(document.fullscreenElement))
  const [hint, setHint] = useState('')
  useEffect(() => {
    const sync = () => setActive(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  async function toggle() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setHint('')
    } catch {
      setHint('En PC también podés usar F11 para alternar la pantalla completa.')
    }
  }
  return (
    <>
      <button type="button" className="secondary-button" aria-pressed={active} onClick={toggle}>
        {active ? 'Salir de pantalla completa' : 'Pantalla completa'}
      </button>
      {hint && <small role="status">{hint}</small>}
    </>
  )
}
