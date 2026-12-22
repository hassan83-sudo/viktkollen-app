import { useState } from 'react'
import EligibilityFields from './EligibilityFields.jsx'
import { signupEligibilityFromUser } from './useCustomerEligibility.js'
import { MORE_COUNTRIES_MESSAGE, eligibilityChoiceComplete } from '../../services/billing/customerEligibility.js'

const ERRORS = {
  AGE_CONFIRMATION_REQUIRED: 'Info on the go is only available to people who are 18 or older.',
  COUNTRY_NOT_AVAILABLE: MORE_COUNTRIES_MESSAGE,
  REGION_NOT_AVAILABLE: MORE_COUNTRIES_MESSAGE,
}

// Visas efter inloggning tills kontot har bekräftat 18+ och ett godkänt land.
export default function EligibilityScreen({ user, onSubmit, onSignOut }) {
  const stored = signupEligibilityFromUser(user) || { adultConfirmed: false, country: '', region: '' }
  const [choice, setChoice] = useState(stored)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    if (!eligibilityChoiceComplete(choice)) {
      setError('Confirm that you are 18 or older and choose your country.')
      return
    }
    setBusy(true)
    setError('')
    const result = await onSubmit(choice).catch(() => ({ ok: false }))
    setBusy(false)
    if (!result?.ok) setError(ERRORS[result?.code] || 'We could not save your answers. Please try again.')
  }

  return (
    <main className="app-shell welcome-shell">
      <section className="welcome-card" aria-labelledby="eligibility-title">
        <p className="eyebrow" style={{ textTransform: 'none' }}>Info on the go</p>
        <h1 id="eligibility-title">Before you start</h1>
        <p className="welcome-subtitle">Info on the go is for adults in the countries where we are available.</p>
        <form className="onboarding-form" onSubmit={handleSubmit}>
          <EligibilityFields value={choice} onChange={setChoice} disabled={busy} />
          <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <button className="secondary-button" type="button" onClick={onSignOut} disabled={busy}>Sign out</button>
        </form>
      </section>
    </main>
  )
}
