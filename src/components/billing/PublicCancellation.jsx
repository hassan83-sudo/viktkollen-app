import { useState } from 'react'

export default function PublicCancellation() {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [checkoutId, setCheckoutId] = useState('')
  const [token, setToken] = useState('')
  const [phase, setPhase] = useState('request')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const enabled = import.meta.env.VITE_BILLING_PUBLIC_CANCEL_STAGING_ENABLED === 'true'
  if (!enabled) return null

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/billing/public-cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(phase === 'request'
          ? { action: 'request', email, checkoutId }
          : { action: 'confirm', token: token.trim().toLowerCase() }),
      })
      const data = await response.json()
      if (!response.ok || !data.ok) throw new Error('unavailable')
      if (phase === 'request') {
        setPhase('confirm')
        setMessage('Si los datos coinciden, recibirás un código por correo electrónico.')
      } else {
        setMessage(`${data.message} Referencia: ${data.reference}`)
      }
    } catch {
      setMessage('No se pudo completar la solicitud. Inténtalo más tarde.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="app-information" aria-label="Baja de servicio">
      <button type="button" className="secondary-button" onClick={() => setOpen((value) => !value)}>
        Botón de Baja de Servicio
      </button>
      {open && (
        <form onSubmit={submit}>
          <p>Solicita la baja sin iniciar sesión. Verificaremos tu correo antes de modificar la suscripción.</p>
          {phase === 'request' ? (
            <>
              <label>Correo electrónico<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label>Número de compra<input required value={checkoutId} onChange={(e) => setCheckoutId(e.target.value)} /></label>
            </>
          ) : (
            <label>Código recibido por correo<input required value={token} onChange={(e) => setToken(e.target.value)} /></label>
          )}
          <button type="submit" disabled={busy}>{busy ? 'Procesando...' : phase === 'request' ? 'Solicitar código' : 'Confirmar baja'}</button>
          {message && <p role="status">{message}</p>}
        </form>
      )}
    </section>
  )
}
