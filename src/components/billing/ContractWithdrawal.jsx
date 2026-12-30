import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCurrentAiAuthorization, hasSameAiAuthUser } from '../../services/ai/aiAuthTransport.js'
import { withdrawalCopy } from '../../i18n/withdrawalCopy.js'
import './ContractWithdrawal.css'

const endpoint = '/api/billing/withdrawal'

export default function ContractWithdrawal({ isAuthenticated, language: languageOverride }) {
  const { i18n } = useTranslation()
  const language = withdrawalCopy[languageOverride]
    ? languageOverride
    : i18n.resolvedLanguage?.startsWith('sv') ? 'sv' : 'en'
  const t = withdrawalCopy[language]
  const [form, setForm] = useState(null)
  const [name, setName] = useState('')
  const [checkoutId, setCheckoutId] = useState('')
  const [email, setEmail] = useState('')
  const [result, setResult] = useState(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // Copy of the chosen contract number: 'copied', 'failed' or ''.
  const [copyState, setCopyState] = useState('')
  useEffect(() => {
    if (copyState !== 'copied') return undefined
    const hide = setTimeout(() => setCopyState(''), 2500)
    return () => clearTimeout(hide)
  }, [copyState])

  async function copyContractNumber(value) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
      } else {
        const area = document.createElement('textarea')
        area.value = value
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        if (!ok) throw new Error('copy')
      }
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  async function invoke(options, previousScope) {
    const auth = await getCurrentAiAuthorization()
    if (!auth.ok || (previousScope && auth.userScope !== previousScope)) throw new Error('auth')
    const response = await fetch(endpoint, {
      method: options ? 'POST' : 'GET',
      cache: 'no-store',
      headers: { Authorization: auth.authorizationHeader, ...(options ? { 'Content-Type': 'application/json' } : {}) },
      ...(options ? { body: JSON.stringify(options) } : {}),
    })
    const payload = await response.json()
    if (!response.ok || !payload.ok || !(await hasSameAiAuthUser(auth.userScope))) throw new Error('withdrawal')
    return { ...payload, scope: auth.userScope }
  }

  async function open() {
    setBusy(true)
    setStatus('')
    try {
      const data = await invoke()
      setForm(data)
      setCheckoutId(data.contracts[0]?.checkout_id ?? '')
    } catch {
      setStatus(t.unavailable)
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (busy) return
    setBusy(true)
    setStatus('')
    try {
      if (isAuthenticated) {
        setResult(await invoke({ checkoutId, name, confirm: true, locale: language, receiptMethod: 'email' }, form.scope))
      } else {
        const response = await fetch(endpoint, {
          method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ checkoutId, email, name, confirm: true, locale: 'en', receiptMethod: 'email' }),
        })
        const payload = await response.json()
        if (!response.ok || !payload.ok) throw new Error('withdrawal')
        setResult(payload)
      }
      setConfirming(false)
    } catch {
      setStatus(t.unavailable)
    } finally {
      setBusy(false)
    }
  }

  function downloadReceipt() {
    const { id, name: consumer, contract, receivedAt } = result.receipt
    const body = [t.received, `${t.name}: ${consumer}`, `${t.contract}: ${contract}`, `UTC: ${receivedAt}`, `${t.reference}: ${id}`, t.notRefund].join('\n')
    const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `viktkollen-withdrawal-${id}.txt`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const uiEnabled = import.meta.env.VITE_BILLING_WITHDRAWAL_STAGING_ENABLED === 'true'
    || import.meta.env.VITE_BILLING_WITHDRAWAL_PRODUCTION_ENABLED === 'true'
  if (!uiEnabled) return null

  return (
    <section className="app-information" id="contract-withdrawal" aria-label={t.title}>
      <h3>{t.title}</h3>
      <p>{t.explainer}</p>
      {!isAuthenticated && !result && (
        <p>
          {language === 'es'
            ? 'Este formulario está disponible sin iniciar sesión. Es el Botón de Arrepentimiento exigido para consumidores en Argentina.'
            : 'This withdrawal form is available without signing in.'}
        </p>
      )}
      {!form && isAuthenticated && <button className="withdrawal-open-button" type="button" disabled={busy} onClick={open}>{t.title}</button>}
      {!isAuthenticated && !result && (
        <form onSubmit={(event) => { event.preventDefault(); if (!busy && !confirming) setConfirming(true) }}>
          <input type="email" aria-label={t.emailField} placeholder={t.emailField} value={email} onChange={(event) => setEmail(event.target.value)} required disabled={confirming || busy} autoComplete="email" />
          <input aria-label={t.purchaseReference} placeholder={t.purchaseReference} value={checkoutId} onChange={(event) => setCheckoutId(event.target.value)} required disabled={confirming || busy} autoComplete="off" aria-describedby="withdrawal-reference-help" />
          <input aria-label={t.name} placeholder={t.name} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required disabled={confirming || busy} autoComplete="name" />
          <p id="withdrawal-reference-help">{t.purchaseReferenceHelp}</p>
          {!confirming ? <button type="submit" disabled={busy || !name.trim() || !email.trim() || !checkoutId.trim()}>{t.review}</button> : (
            <><p>{t.confirmQuestion}</p><button type="button" disabled={busy} onClick={submit}>{t.confirm}</button>{' '}<button type="button" disabled={busy} onClick={() => setConfirming(false)}>{t.back}</button></>
          )}
        </form>
      )}
      {form && !form.contracts.length && <p role="status">{t.noContracts}</p>}
      {form?.contracts.length > 0 && !result && (
        <form onSubmit={(event) => {
          event.preventDefault()
          if (!busy && !confirming) setConfirming(true)
        }}>
          <label>
            {t.contract}
            <select value={checkoutId} onChange={(event) => { setCheckoutId(event.target.value); setCopyState('') }} disabled={confirming || busy} required>
              {form.contracts.map((contract) => (
                <option key={contract.checkout_id} value={contract.checkout_id}>
                  {new Date(contract.purchased_at).toLocaleDateString(language)} · {contract.checkout_id}
                </option>
              ))}
            </select>
          </label>
          {checkoutId ? (
            <div className="withdrawal-contract-number">
              {/* The full number, exactly as chosen, wrapped so it never scrolls sideways. */}
              <code>{checkoutId}</code>
              <button type="button" className="withdrawal-copy-button" aria-label={t.copyContractLabel} onClick={() => { void copyContractNumber(checkoutId) }}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
                {t.copyContract}
              </button>
              {copyState ? <span className={copyState === 'copied' ? 'withdrawal-copy-status' : 'withdrawal-copy-status is-error'} role="status">{copyState === 'copied' ? t.copied : t.copyFailed}</span> : null}
            </div>
          ) : null}
          <label>{t.name}<input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required disabled={confirming || busy} autoComplete="name" /></label>
          <p>{t.email} <b>{form.email}</b></p>
          {!confirming ? (
            <button type="submit" disabled={busy || !name.trim()}>{t.review}</button>
          ) : (
            <>
              <p>{t.confirmQuestion}</p>
              <button type="button" disabled={busy} onClick={submit}>{t.confirm}</button>{' '}
              <button type="button" disabled={busy} onClick={() => setConfirming(false)}>{t.back}</button>
            </>
          )}
        </form>
      )}
      {status && <p role="alert">{status}</p>}
      {result && (
        <div>
          <p role="status">{t.received} {t.reference}: {result.receipt.id}. {t.notRefund}</p>
          <p>{result.emailAccepted ? t.emailAccepted : t.emailPending}</p>
          <button type="button" onClick={downloadReceipt}>{t.download}</button>{' '}
          {!result.emailAccepted && <button type="button" disabled={busy} onClick={submit}>{t.retry}</button>}
        </div>
      )}
    </section>
  )
}
