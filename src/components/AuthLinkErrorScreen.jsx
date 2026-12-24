import { useEffect, useState } from 'react'
import BrandLockup from './app/BrandLockup.jsx'
import { supabase } from '../services/supabaseClient.js'
import { getConfirmationRedirectUrl } from '../services/auth/authLinkError.js'
import './AccountCreated.css'

const RESEND_COOLDOWN_SECONDS = 60

// Shown when a confirmation link is invalid, expired or already used. It never
// shows the start page, so a failed confirmation cannot look like a success.
export default function AuthLinkErrorScreen({ error, signedInEmail = '', onContinue }) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const expired = /expired|used|otp/i.test(`${error?.code} ${error?.description}`)

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  async function resend(event) {
    event.preventDefault()
    const address = email.trim()
    if (!supabase || busy || cooldown > 0 || !address) return
    setBusy(true)
    setNotice('')
    setFailure('')
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email: address,
      options: { emailRedirectTo: getConfirmationRedirectUrl() },
    }).catch((caught) => ({ error: caught }))
    setBusy(false)
    setCooldown(RESEND_COOLDOWN_SECONDS)
    if (resendError) setFailure('The email could not be sent. Check the address and try again.')
    else setNotice('If the address belongs to an unconfirmed account, a new confirmation email is on its way.')
  }

  return (
    <main className="app-shell welcome-shell">
      <section className="welcome-card account-created" aria-labelledby="auth-link-error-title">
        <BrandLockup showMark={false} />
        <div className="account-created-check is-error" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 7v6M12 17h.01" /></svg>
        </div>
        <h1 id="auth-link-error-title">Confirmation link not valid</h1>
        <p className="account-created-text">
          {expired
            ? 'This confirmation link has expired or has already been used. Your email address has not been confirmed with this link.'
            : 'This confirmation link could not be used. Your email address has not been confirmed with this link.'}
        </p>
        {signedInEmail ? (
          <p className="account-created-text">You are still signed in as <strong>{signedInEmail}</strong>. This link did not change that account.</p>
        ) : null}
        <hr className="account-created-divider" />
        <h2 className="account-created-help">Request a new confirmation email</h2>
        <form className="account-created-actions" onSubmit={resend}>
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" required disabled={busy} />
          </label>
          <button className="account-created-resend" type="submit" disabled={busy || cooldown > 0 || !supabase}>
            {busy ? 'Sending...' : cooldown > 0 ? `Resend email in ${cooldown} seconds` : 'Send a new confirmation email'}
          </button>
          <button className="account-created-back" type="button" onClick={onContinue}>
            {signedInEmail ? 'Continue to InfoOnTheGo' : <><span aria-hidden="true">←</span> Back to sign in</>}
          </button>
        </form>
        {notice ? <p className="account-created-text" role="status">{notice}</p> : null}
        {failure ? <p className="form-error" role="alert">{failure}</p> : null}
      </section>
    </main>
  )
}
