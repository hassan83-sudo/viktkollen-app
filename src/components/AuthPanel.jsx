import { useEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { getActiveLanguageCode } from '../i18n/index.js'
import { supabase } from '../services/supabaseClient.js'
import {
  completePasswordRecovery,
  getAuthErrorMessage,
  requestPasswordReset,
  signUpWithEmail,
} from '../services/authService.js'
import { isNewCustomerMarketOpen, regionRequired } from '../services/billing/billingCountries.js'
import BillingCountryPicker from './billing/BillingCountryPicker.jsx'
import { signupTestCountry } from '../services/marketTestSignup.js'
import ContractWithdrawal from './billing/ContractWithdrawal.jsx'
import BrandLockup from './app/BrandLockup.jsx'
import './AccountCreated.css'
import { getConfirmationRedirectUrl } from '../services/auth/authLinkError.js'
import { PrivacyPolicyText, PurchaseTermsText } from './legal/LegalDocuments.jsx'

// Eye button inside a password field; each field has its own.
// Open eye = the password is shown; crossed-out eye = it is hidden (default).
function PasswordVisibilityToggle({ visible, onToggle, label, disabled }) {
  return (
    <button type="button" className="password-eye" onClick={onToggle} disabled={disabled} aria-pressed={visible} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
        {visible ? null : <path d="M4 4l16 16" />}
      </svg>
    </button>
  )
}

const PASSWORD_RESET_COOLDOWN_SECONDS = 60
// Purchase terms or privacy policy opened from the sign-up form, before an account exists.
function SignUpLegalDialog({ kind, onClose }) {
  const { t } = useTranslation('settings')
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  const title = kind === 'terms' ? t('legal.terms') : t('legal.privacy')
  return (
    <div className="signup-legal-backdrop" onClick={onClose}>
      <div className="signup-legal-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        {kind === 'terms' ? <PurchaseTermsText t={t} /> : <PrivacyPolicyText t={t} />}
        <button ref={closeRef} className="secondary-button" type="button" onClick={onClose}>{t('billing.signupLegalClose')}</button>
      </div>
    </div>
  )
}

function SignUpInformation({ country }) {
  const { t } = useTranslation('settings')
  const [open, setOpen] = useState('')
  const link = (kind) => <button className="signup-legal-link" type="button" onClick={() => setOpen(kind)} />
  return (
    <div className="signup-information">
      <p className="signup-legal-links"><Trans t={t} i18nKey="billing.signupLegalShort" components={{ terms: link('terms'), privacy: link('privacy') }} /></p>
      <details className="signup-more-information">
        <summary>{t('billing.signupMoreInformation')}</summary>
        <div className="signup-information-details">
          <p>{t('billing.signupStorage')}</p>
          <p>{t('billing.signupMoreCountries')}</p>
          <p>{t(country === 'SE' ? 'billing.signupCurrencyNoticeSweden' : 'billing.signupCurrencyNotice')}</p>
          <p>{t('billing.signupAge')}</p>
        </div>
      </details>
      {open ? <SignUpLegalDialog kind={open} onClose={() => setOpen('')} /> : null}
    </div>
  )
}
const PASSWORD_RECOVERY_EVENT = 'viktkollen:password-recovery'
const PASSWORD_RECOVERY_STORAGE_KEY = 'viktkollen.passwordRecovery'

export function isArgentinaVisitor(runtime = typeof navigator === 'undefined' ? null : navigator) {
  const tags = [runtime?.language, ...(runtime?.languages || [])].filter(Boolean)
  for (const tag of tags) {
    try {
      if (new Intl.Locale(String(tag)).region === 'AR') return true
    } catch {
      if (String(tag).toLowerCase() === 'es-ar') return true
    }
  }
  try {
    return String(Intl.DateTimeFormat().resolvedOptions().timeZone || '').startsWith('America/Argentina')
  } catch {
    return false
  }
}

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
  const { t } = useTranslation('settings')
  const [mode, setMode] = useState(() =>
    isRecoveryLink() ? 'choose-new-password' : 'sign-in',
  )
  const [email, setEmail] = useState('')
  const [formError, setFormError] = useState('')
  const [formNotice, setFormNotice] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [showWithdrawal, setShowWithdrawal] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [resetCooldown, setResetCooldown] = useState(0)
  const [ageConfirmed, setAgeConfirmed] = useState(false)
  const [residenceCountry, setResidenceCountry] = useState('')
  const [residenceRegion, setResidenceRegion] = useState('')
  // Time-limited registration test exception for one exact address (see marketTestSignup.js).
  const [testCountry, setTestCountry] = useState('')
  const isConfigured = Boolean(authStatus?.authEnabled)
  const isResettingPassword = mode === 'reset-password'
  const isSigningUp = mode === 'sign-up'
  const isChoosingNewPassword = mode === 'choose-new-password'
  const isBusy = authLoading || resetLoading
  const isCreatingAccount = isSigningUp && resetLoading

  useEffect(() => {
    if (mode !== 'sign-up') return undefined
    let active = true
    signupTestCountry(email).then((country) => { if (active) setTestCountry(country) }).catch(() => {})
    return () => { active = false }
  }, [email, mode])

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

  const argentinaVisitor = isArgentinaVisitor()
  const withdrawalTitle = argentinaVisitor ? 'Botón de Arrepentimiento' : 'Withdraw from the contract'

  function changeMode(nextMode) {
    setMode(nextMode)
    setFormError('')
    setFormNotice('')
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
    setShowConfirmPassword(false)
    setShowWithdrawal(false)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (isSigningUp && isBusy) return
    setFormError('')
    setFormNotice('')

    if (isChoosingNewPassword) {
      if (!password || !confirmPassword) {
        setFormError('Enter the new password twice.')
        return
      }

      if (password.length < 6) {
        setFormError('The password must be at least 6 characters.')
        return
      }

      if (password !== confirmPassword) {
        setFormError('The passwords do not match.')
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
      setFormNotice('Your password has been changed. Sign in with your new password.')
      return
    }

    const normalizedEmail = email.trim()

    if (!normalizedEmail) {
      setFormError('Enter your email address.')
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
        'Reset link sent. Check your email. You can send a new link in 60 seconds.',
      )
      return
    }

    if (!password) {
      setFormError('Enter your email address and password.')
      return
    }

    if (password.length < 6) {
      setFormError('The password must be at least 6 characters.')
      return
    }

    if (isSigningUp) {
      if (!confirmPassword || password !== confirmPassword) {
        setFormError('The passwords do not match.')
        return
      }
      if (!ageConfirmed) {
        setFormError('You must be 18 or older to use InfoOnTheGo.')
        return
      }
      if (!isNewCustomerMarketOpen(residenceCountry, residenceRegion)
        && !(testCountry && residenceCountry === testCountry && !residenceRegion)) {
        setFormError(regionRequired(residenceCountry) ? 'Select an approved US state.' : 'Select an approved country.')
        return
      }
      setResetLoading(true)
      let result
      try {
        result = await signUpWithEmail({
          email: normalizedEmail,
          password,
          languageCode: getActiveLanguageCode(),
          country: residenceCountry,
          region: residenceRegion,
        })
      } catch (error) {
        setFormError(getAuthErrorMessage(error))
        return
      } finally {
        setResetLoading(false)
      }
      const { data, error } = result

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
          ? 'Your account has been created and you are signed in.'
          : 'Your account has been created. Check your email to confirm your account before signing in.',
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
      const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: getConfirmationRedirectUrl() } })
      if (error) {
        setFormError(getAuthErrorMessage(error))
      } else {
        setFormNotice('A new confirmation link has been requested. Check your email.')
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
        <section className="welcome-card account-created">
          <BrandLockup showMark={false} />
          <div className="account-created-check" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </div>
          <h1>Account created!</h1>
          <p className="account-created-text">We’ve sent a confirmation email to:</p>
          <p className="account-created-email">{email.trim()}</p>
          <p className="account-created-text">Open the email and confirm your email address to start using InfoOnTheGo.</p>
          <hr className="account-created-divider" />
          <h2 className="account-created-help">Didn’t receive the email?</h2>
          <p className="account-created-text">Please check your spam or junk folder.</p>
          <div className="account-created-actions">
            <button className="account-created-resend" type="button" onClick={resendConfirmation} disabled={!isConfigured || isBusy || resetCooldown > 0}>
              {isBusy ? 'Sending...' : resetCooldown > 0 ? `Resend email in ${resetCooldown} seconds` : 'Resend email'}
            </button>
            <button className="account-created-back" type="button" onClick={() => changeMode('sign-in')} disabled={isBusy}>
              <span aria-hidden="true">←</span> Back to sign in
            </button>
          </div>
          {formNotice && !formNotice.startsWith('Your account has been created') && <p className="account-created-text" role="status">{formNotice}</p>}
          {formError && <p className="form-error" role="alert">{formError}</p>}
        </section>
      </main>
    )
  }

  return (
    <main className={`app-shell welcome-shell${isSigningUp ? ' welcome-shell--signup' : ''}`}>
      <section className={`welcome-card${isSigningUp ? ' welcome-card--signup' : ''}`}>
        <BrandLockup showMark={false} />
        {(mode === 'sign-in' || isSigningUp) && (
          <div className="auth-mode-tabs" role="group" aria-label="Account options">
            {[ ['sign-in', 'Sign in'], ['sign-up', 'Create account'] ].map(([value, label]) => (
              <button key={value} type="button" className="secondary-button" aria-pressed={mode === value} disabled={!isConfigured || isBusy} onClick={() => changeMode(value)} style={{ width: '100%', background: mode === value ? '#2563eb' : 'transparent', color: mode === value ? '#fff' : 'inherit', border: '1px solid #64748b', borderRadius: 12 }}>{label}</button>
            ))}
          </div>
        )}
        {(isChoosingNewPassword || isResettingPassword) && (
          <h1>
            {isChoosingNewPassword ? 'Choose a new password' : 'Forgot your password?'}
          </h1>
        )}
        {(isChoosingNewPassword || isResettingPassword) && (
          <p className="welcome-subtitle">
            {isChoosingNewPassword
              ? 'Enter your new password twice and save it.'
              : 'Enter the email address for your account and we will send you a reset link.'}
          </p>
        )}

        <form className="onboarding-form" onSubmit={handleSubmit}>
          {!isChoosingNewPassword && (
            <label className="field">
              <span>Email</span>
              <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" disabled={!isConfigured || isBusy} required />
            </label>
          )}

          {!isResettingPassword && (
            <label className={`field${isSigningUp ? ' signup-password-field' : ''}`}>
              <span id="auth-password-label">{isChoosingNewPassword ? 'New password' : 'Password'}</span>
              <span className="password-input">
                <input aria-labelledby="auth-password-label" type={showPassword ? 'text' : 'password'} autoComplete={isChoosingNewPassword || isSigningUp ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 6 characters" disabled={!isConfigured || isBusy} required />
                <PasswordVisibilityToggle visible={showPassword} onToggle={() => setShowPassword((visible) => !visible)} label={isChoosingNewPassword ? 'New password' : 'Password'} disabled={!isConfigured || isBusy} />
              </span>
            </label>
          )}

          {(isChoosingNewPassword || isSigningUp) && (
            <label className={`field${isSigningUp ? ' signup-password-field' : ''}`}>
              <span id="auth-confirm-password-label">{isChoosingNewPassword ? 'Repeat new password' : 'Confirm password'}</span>
              <span className="password-input">
                <input aria-labelledby="auth-confirm-password-label" type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter the password again" disabled={!isConfigured || isBusy} required />
                <PasswordVisibilityToggle visible={showConfirmPassword} onToggle={() => setShowConfirmPassword((visible) => !visible)} label={isChoosingNewPassword ? 'Repeated password' : 'Confirm password'} disabled={!isConfigured || isBusy} />
              </span>
            </label>
          )}

          {isSigningUp && (
            <>
              <label className="field signup-age-confirmation">
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={(event) => setAgeConfirmed(event.target.checked)}
                  disabled={!isConfigured || isBusy}
                  required
                />
                <span>I confirm that I am 18 years of age or older.</span>
              </label>
              <BillingCountryPicker
                extraCountries={testCountry ? [testCountry] : []}
                language={getActiveLanguageCode()}
                value={residenceCountry}
                region={residenceRegion}
                onChange={(code) => { setResidenceCountry(code); setResidenceRegion('') }}
                onRegionChange={setResidenceRegion}
                compact
                currencyNote={t('billing.signupCurrencyNoticeSweden')}
              />
              <SignUpInformation country={residenceCountry} />
            </>
          )}

          <button type="submit" className={isSigningUp ? 'signup-submit' : undefined} aria-busy={isCreatingAccount || undefined} style={{ background: 'linear-gradient(100deg, #2563eb, #7c3aed)', color: '#fff' }} disabled={!isConfigured || isBusy || (isResettingPassword && resetCooldown > 0)}>
            {isCreatingAccount
              ? 'Creating account…'
              : isBusy
                ? 'Checking...'
                : isChoosingNewPassword
                  ? 'Save new password'
                  : isResettingPassword
                    ? resetCooldown > 0
                      ? `Send again in ${resetCooldown} s`
                      : 'Send reset link'
                    : isSigningUp
                      ? 'Create account'
                      : 'Sign in'}
            {isCreatingAccount && <span className="signup-submit-progress" aria-hidden="true" />}
          </button>
          {isCreatingAccount && <span className="signup-loading-announcement" role="status">Creating account…</span>}

          {mode === 'sign-in' && (
            <button className="secondary-button" type="button" onClick={() => changeMode('reset-password')} disabled={!isConfigured || isBusy}>Forgot your password?</button>
          )}

          {isResettingPassword && (
            <button className="secondary-button" type="button" onClick={() => changeMode('sign-in')} disabled={isBusy}>Back to sign in</button>
          )}
        </form>

        {(mode === 'sign-in' || isSigningUp) && (
          <>
            <button
              className={`secondary-button${isSigningUp ? ' signup-withdrawal' : ''}`}
              type="button"
              aria-expanded={showWithdrawal}
              aria-controls="contract-withdrawal"
              disabled={isBusy}
              onClick={() => setShowWithdrawal((open) => !open)}
            >
              {withdrawalTitle}
              {' '}
              <span aria-hidden="true">{showWithdrawal ? '▲' : '▼'}</span>
            </button>
            {showWithdrawal ? <ContractWithdrawal isAuthenticated={false} language={argentinaVisitor ? 'es' : 'en'} /> : null}
          </>
        )}

        {!isConfigured && <p className="welcome-note">Sign-in is not available right now.</p>}
        {(formNotice || authNotice) && (
          <p
            className="welcome-note"
            role="status"
            style={formNotice.startsWith('Your account has been created') ? {
              color: '#93c5fd',
              fontSize: '1.05rem',
              fontWeight: 600,
              lineHeight: 1.5,
            } : formNotice.startsWith('Reset link sent') ? {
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
