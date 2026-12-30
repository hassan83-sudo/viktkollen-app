import { useEffect, useState } from 'react'

// A purchase number is the app's internal reference for a purchase (the
// checkout id), never card details. The whole exact reference is copied.
export default function CopyablePurchaseNumber({
  checkoutId,
  copiedLabel,
  copyLabel,
  copyText = '',
  headingLabel = '',
  purchasedAtLabel,
  variant = 'inline',
}) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(timer)
  }, [copied])
  if (!checkoutId) return null

  async function copy() {
    try {
      await navigator.clipboard.writeText(checkoutId)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  if (variant === 'card') {
    return (
      <div className="purchase-number">
        {purchasedAtLabel ? <p className="purchase-number-date">{purchasedAtLabel}</p> : null}
        <div className="purchase-number-head">
          <p className="purchase-number-title">{headingLabel}</p>
          <button
            aria-label={copied ? copiedLabel : copyLabel}
            className="purchase-number-copy"
            type="button"
            onClick={copy}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></svg>
            <span>{copied ? copiedLabel : (copyText || copyLabel)}</span>
          </button>
        </div>
        <p className="purchase-number-value">{checkoutId}</p>
        <span className="sr-only" role="status">{copied ? copiedLabel : ''}</span>
      </div>
    )
  }

  return (
    <p>
      <span>{purchasedAtLabel ? `${purchasedAtLabel} · ${checkoutId}` : checkoutId}</span>
      {' '}
      <button className="secondary-button" type="button" onClick={copy}>
        {copied ? copiedLabel : copyLabel}
      </button>
    </p>
  )
}
