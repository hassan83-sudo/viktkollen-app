import { useEffect, useState } from 'react'
import { getActiveLanguageCode } from '../i18n/index.js'
import { supabase } from '../services/supabaseClient.js'
import {
  completePasswordRecovery,
  getAuthErrorMessage,
  requestPasswordReset,
  signUpWithEmail,
} from '../services/authService.js'

const PASSWORD_RESET_COOLDOWN_SECONDS = 60
const PASSWORD_RECOVERY_EVENT = 'viktkollen:password-recovery'
const PASSWORD_RECOVERY_STORAGE_KEY = 'viktkollen.passwordRecovery'

function isRecoveryLink() {
  if (typeof window === 'undefined') {
    return false
  }

  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))

  return (
    search.get('passwordRecovery') === '1' ||
    hash.get('type') === 'recovery' ||
    window.sessionStorage.getItem(PASSWORD_RECOVERY_STORAGE_KEY) === '1'
  )
}

function AuthPanel({
  authError,
  authLoading,
  authNotice,
  authStatus,
  onSignIn,
}) {
  const [mode, setMode] = useState(() =>
    isRecoveryLink() ? 'choose-new-password' : 'sign-in',
  )
  const [email, setEmail] = useState('')
  const [formError, setFormError] = useState('')
  const [formNotice, setFormNotice] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [resetCooldown, setResetCooldown] = useState(0)
  const isConfigured = Boolean(authStatus?.authEnabled)
  const isResettingPassword = mode === 'reset-password'
  const isSigningUp = mode === 'sign-up'
  const isChoosingNewPassword = mode === 'choose-new-password'
  const isBusy = authLoading || resetLoading

  useEffect(() => {
    function showPasswordRecovery() {
      setMode('choose-new-password')
      setFormError('')
      setFormNotice('')
      setPassword('')
      setConfirmPassword('')
    }

    window.addEventListener(PASSWORD_RECOVERY_EVENT, showPasswordRecovery)
    return () => window.removeEventListener(PASSWORD_RECOVERY_EVENT, showPasswordRecovery)
  }, [])

  useEffect(() => {
    if (resetCooldown <= 0) {
      return undefined
    }

    const timerId = window.setTimeout(() => {
      setResetCooldown((seconds) => Math.max(0, seconds - 1))
    }, 1000)

    return () => window.clearTimeout(timerId)
  }, [resetCooldown])

  function changeMode(nextMode) {
    setMode(nextMode)
    setFormError('')
    setFormNotice('')
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')
    setFormNotice('')

    if (isChoosingNewPassword) {
      if (!password || !confirmPassword) {
        setFormError('Fyll i det nya lösenordet två gånger.')
        return
      }

      if (password.length < 6) {
        setFormError('Lösenordet behöver vara minst 6 tecken.')
        return
      }

      if (password !== confirmPassword) {
        setFormError('Lösenorden matchar inte.')
        return
      }

      setResetLoading(true)
      const { error } = await completePasswordRecovery(password)
      setResetLoading(false)

      if (error) {
        setFormError(getAuthErrorMessage(error))
        return
      }

      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(PASSWORD_RECOVERY_STORAGE_KEY)
        window.history.replaceState({}, '', window.location.pathname)
      }

      setPassword('')
      setConfirmPassword('')
      setMode('sign-in')
      setFormNotice('Lösenordet är ändrat. Logga in med ditt nya lösenord.')
      return
    }

    const normalizedEmail = email.trim()

    if (!normalizedEmail) {
      setFormError('Fyll i din e-postadress.')
      return
    }

    if (isResettingPassword) {
      if (resetCooldown > 0) {
        return
      }

      setResetLoading(true)
      const { error } = await requestPasswordReset(normalizedEmail)
      setResetLoading(false)

      if (error) {
        const errorMessage = String(error?.message || '').toLocaleLowerCase('sv-SE')
        if (errorMessage.includes('rate limit')) {
          setResetCooldown(PASSWORD_RESET_COOLDOWN_SECONDS)
        }
        setFormError(getAuthErrorMessage(error))
        return
      }

      setResetCooldown(PASSWORD_RESET_COOLDOWN_SECONDS)
      setFormNotice(
        'Återställningslänk skickad. Kontrollera din e-post. Du kan skicka en ny länk om 60 sekunder.',
      )
      return
    }

    if (!password) {
      setFormError('Fyll i e-post och lösenord.')
      return
    }

    if (password.length < 6) {
      setFormError('Lösenordet behöver vara minst 6 tecken.')
      return
    }

    if (isSigningUp) {
      if (!confirmPassword || password !== confirmPassword) {
        setFormError('Lösenorden matchar inte.')
        return
      }
      setResetLoading(true)
      const { data, error } = await signUpWithEmail({
        email: normalizedEmail,
        password,
        languageCode: getActiveLanguageCode(),
      })
      setResetLoading(false)

      if (error) {
        setFormError(getAuthErrorMessage(error))
        return
      }

      setPassword('')
      setConfirmPassword('')
      setMode(data?.session ? 'sign-in' : 'confirm-email')
      setResetCooldown(data?.session ? 0 : PASSWORD_RESET_COOLDOWN_SECONDS)
      setFormNotice(
        data?.session
          ? 'Kontot är skapat och du är inloggad.'
          : 'Kontot är skapat. Kontrollera din e-post för att bekräfta kontot innan du loggar in.',
      )
      return
    }

    await onSignIn({ email: normalizedEmail, password })
  }

  async function resendConfirmation() {
    if (!supabase || isBusy || resetCooldown > 0) return
    setResetLoading(true)
    setFormError('')
    setFormNotice('')
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() })
      if (error) {
        setFormError(getAuthErrorMessage(error))
      } else {
        setFormNotice('En ny bekräftelselänk har begärts. Kontrollera din e-post.')
      }
      setResetCooldown(PASSWORD_RESET_COOLDOWN_SECONDS)
    } catch (error) {
      setFormError(getAuthErrorMessage(error))
    } finally {
      setResetLoading(false)
    }
  }

  if (mode === 'confirm-email') {
    return (
      <main className="app-shell welcome-shell">
        <section className="welcome-card">
          <div aria-hidden="true" style={{ color: '#93c5fd', textAlign: 'center', fontSize: '2.5rem' }}>✓</div>
          <h1>Ditt konto är skapat!</h1>
          <p className="welcome-subtitle">Kontrollera din e-post för att bekräfta kontot.</p>
          <p className="welcome-note" style={{ overflowWrap: 'anywhere' }}>{email.trim()}</p>
          <p className="welcome-note">Bekräfta din e-postadress för att börja använda AppsOnTheGo. Kontrollera även skräpposten.</p>
          <div className="onboarding-form">
            <button className="secondary-button" type="button" onClick={resendConfirmation} disabled={!isConfigured || isBusy || resetCooldown > 0}>
              {isBusy ? 'Skickar...' : resetCooldown > 0 ? `Skicka igen om ${resetCooldown} s` : 'Skicka bekräftelsemejl igen'}
            </button>
            <button type="button" onClick={() => changeMode('sign-in')} disabled={isBusy}>Tillbaka till inloggning</button>
          </div>
          {formNotice && !formNotice.startsWith('Kontot är skapat') && <p className="welcome-note" role="status">{formNotice}</p>}
          {formError && <p className="form-error" role="alert">{formError}</p>}
        </section>
      </main>
    )
  }

  return (
    <main className="app-shell welcome-shell">
      <section className="welcome-card">
        <p className="eyebrow" style={{ textTransform: 'none' }}>AppsOnTheGo</p>
        {(mode === 'sign-in' || isSigningUp) && (
          <div role="group" aria-label="Kontoval" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 16 }}>
            {[ ['sign-in', 'Logga in'], ['sign-up', 'Skapa konto'] ].map(([value, label]) => (
              <button key={value} type="button" className="secondary-button" aria-pressed={mode === value} disabled={!isConfigured || isBusy} onClick={() => changeMode(value)} style={{ width: '100%', background: mode === value ? '#2563eb' : 'transparent', color: mode === value ? '#fff' : 'inherit', border: '1px solid #64748b', borderRadius: 12 }}>{label}</button>
            ))}
          </div>
        )}
        <h1>
          {isChoosingNewPassword
            ? 'Välj nytt lösenord'
            : isResettingPassword
              ? 'Glömt lösenord?'
              : isSigningUp
                ? 'Skapa konto'
                : 'Logga in'}
        </h1>
        {mode !== 'sign-in' && (
          <p className="welcome-subtitle">
            {isChoosingNewPassword
              ? 'Skriv ditt nya lösenord två gånger och spara det.'
              : isResettingPassword
                ? 'Ange e-postadressen till ditt konto så skickar vi en återställningslänk.'
                : isSigningUp
                  ? 'Skapa ett konto med din e-postadress och ett lösenord.'
                  : 'Använd e-post och lösenord. Din vikt, mat, check-ins, bilder och chatt ligger fortfarande lokalt i den här webbläsaren.'}
          </p>
        )}

        <form className="onboarding-form" onSubmit={handleSubmit}>
          {!isChoosingNewPassword && (
            <label className="field">
              <span>E-post</span>
              <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="namn@example.com" disabled={!isConfigured || isBusy} required />
            </label>
          )}

          {!isResettingPassword && (
            <label className="field">
              <span>{isChoosingNewPassword ? 'Nytt lösenord' : 'Lösenord'}</span>
              <input type={showPassword ? 'text' : 'password'} autoComplete={isChoosingNewPassword || isSigningUp ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Minst 6 tecken" disabled={!isConfigured || isBusy} required />
            </label>
          )}

          {(isChoosingNewPassword || isSigningUp) && (
            <label className="field">
              <span>{isChoosingNewPassword ? 'Upprepa nytt lösenord' : 'Bekräfta lösenord'}</span>
              <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Skriv lösenordet igen" disabled={!isConfigured || isBusy} required />
            </label>
          )}

          {!isResettingPassword && (
            <button className="secondary-button" type="button" onClick={() => setShowPassword((visible) => !visible)} disabled={!isConfigured || isBusy} aria-pressed={showPassword}>
              {showPassword ? 'Dölj lösenord' : 'Visa lösenord'}
            </button>
          )}

          <button type="submit" style={{ background: 'linear-gradient(100deg, #2563eb, #7c3aed)', color: '#fff' }} disabled={!isConfigured || isBusy || (isResettingPassword && resetCooldown > 0)}>
            {isBusy
              ? 'Kontrollerar...'
              : isChoosingNewPassword
                ? 'Spara nytt lösenord'
                : isResettingPassword
                  ? resetCooldown > 0
                    ? `Skicka igen om ${resetCooldown} s`
                    : 'Skicka återställningslänk'
                  : isSigningUp
                    ? 'Skapa konto'
                    : 'Logga in'}
          </button>

          {mode === 'sign-in' && (
            <>
              <button className="secondary-button" type="button" onClick={() => changeMode('reset-password')} disabled={!isConfigured || isBusy}>Glömt lösenord?</button>
            </>
          )}


          {isResettingPassword && (
            <button className="secondary-button" type="button" onClick={() => changeMode('sign-in')} disabled={isBusy}>Tillbaka till inloggning</button>
          )}
        </form>

        {!isConfigured && <p className="welcome-note">Supabase Auth är inte konfigurerat ännu. Lägg till VITE_SUPABASE_URL och VITE_SUPABASE_ANON_KEY för att aktivera inloggning.</p>}
        {(formNotice || authNotice) && (
          <p
            className="welcome-note"
            role="status"
            style={formNotice.startsWith('Kontot är skapat') ? {
              color: '#93c5fd',
              fontSize: '1.05rem',
              fontWeight: 600,
              lineHeight: 1.5,
            } : formNotice.startsWith('Återställningslänk skickad') ? {
              color: '#86efac',
              fontWeight: 600,
              lineHeight: 1.5,
            } : undefined}
          >
            {formNotice || authNotice}
          </p>
        )}
        {(formError || authError) && <p className="form-error" role="alert">{formError || authError}</p>}
      </section>
    </main>
  )
}

export default AuthPanel
