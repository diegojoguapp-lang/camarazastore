import { useEffect, useRef, useState } from 'react'

// The reader and video stream are only loaded while the camera dialog is open.
export function CountScanner({ onRead, onClose }) {
  const video = useRef(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const preview = video.current
    let disposed = false
    let stream, controls
    const stop = () => {
      controls?.stop()
      stream?.getTracks().forEach(track => track.stop())
    }
    async function start() {
      try {
        const { BrowserMultiFormatOneDReader } = await import('@zxing/browser')
        if (disposed) return
        const reader = new BrowserMultiFormatOneDReader(undefined, { delayBetweenScanAttempts: 180 })
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false
        })
        if (disposed) return stop()
        controls = await reader.decodeFromStream(stream, preview, (result, _, scanner) => {
          if (!disposed && result?.getText()) {
            scanner.stop()
            onRead(result.getText())
          }
        })
        if (disposed) stop()
        else setReady(true)
      } catch (err) {
        stop()
        if (!disposed) setError(err.name === 'NotAllowedError'
          ? 'Habilitá la cámara en el navegador o ingresá el código a mano.'
          : 'No se pudo abrir la cámara. Podés buscar por nombre o código.')
      }
    }
    const hide = () => { if (document.hidden) onClose() }
    document.addEventListener('visibilitychange', hide)
    start()
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', hide)
      stop()
    }
  }, [onRead, onClose])

  return <div className="count-camera">
    <h2>Escanear código de barras</h2>
    <video ref={video} muted playsInline autoPlay hidden={!!error} aria-label="Vista de la cámara"/>
    {error ? <p role="alert">{error}</p> : <p role="status">{ready ? 'Centrá las barras en la cámara.' : 'Abriendo cámara…'}</p>}
    <button className="secondary-button" onClick={onClose}>Ingresar a mano</button>
  </div>
}
