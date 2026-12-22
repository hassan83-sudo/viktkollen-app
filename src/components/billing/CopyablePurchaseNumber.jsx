import { useState } from 'react'

export default function CopyablePurchaseNumber({ checkoutId, copiedLabel, copyLabel, purchasedAtLabel }) {
  const [copied, setCopied] = useState(false)
  if (!checkoutId) return null

  async function copy() {
    try {
      await navigator.clipboard.writeText(checkoutId)
      setCopied(true)
    } catch {
      setCopied(false)
    }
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
