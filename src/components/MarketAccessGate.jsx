import { useState } from 'react'
import { getActiveLanguageCode } from '../i18n/index.js'
import { saveMarketAccess } from '../services/authService.js'
import { isPaymentMarketEnabled, regionRequired } from '../services/billing/billingCountries.js'
import { readMarketAccessMetadata } from '../services/marketAccess.js'
import BillingCountryPicker from './billing/BillingCountryPicker.jsx'

export default function MarketAccessGate({ onSaved, user = null }) {
  const existing = readMarketAccessMetadata(user || {})
  const [ageConfirmed, setAgeConfirmed] = useState(existing.ageConfirmed18)
  const [country, setCountry] = useState(existing.residenceCountry || '')
  const [region, setRegion] = useState(existing.residenceRegion || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const countryReady = isPaymentMarketEnabled(country, region)

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (!ageConfirmed) {
      setError('You must be 18 or older to use Info on the go.')
      return
    }
    if (!countryReady) {
      setError(regionRequired(country) ? 'Select an approved US state.' : 'Select an approved country.')
      return
    }
    setBusy(true)
    setError('')
    const { error: saveError } = await saveMarketAccess({ country, region })
    setBusy(false)
    if (saveError) {
      setError(saveError.message || 'The confirmation could not be saved.')
      return
    }
    onSaved?.()
  }

  return (
    <main className="app-shell welcome-shell">
      <section className="welcome-card">
        <p className="eyebrow" style={{ textTransform: 'none' }}>AppsOnTheGo</p>
        <h1>Confirm age and country</h1>
        <p className="welcome-subtitle">Info on the go is available to customers aged 18 or older in approved countries.</p>
        <form className="onboarding-form" onSubmit={submit}>
          <label className="field" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={ageConfirmed} onChange={(event) => setAgeConfirmed(event.target.checked)} required />
            <span>I confirm that I am 18 years of age or older.</span>
          </label>
          <BillingCountryPicker
            language={getActiveLanguageCode()}
            value={country}
            region={region}
            onChange={(code) => { setCountry(code); setRegion('') }}
            onRegionChange={setRegion}
          />
          <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
        </form>
      </section>
    </main>
  )
}
