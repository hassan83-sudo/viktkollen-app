import { useEffect, useRef } from 'react'
import {
  clipSupportMessage,
  formatSupportCharacterCount,
  SUPPORT_MESSAGE_MAX_CHARS,
  supportMessageLength,
} from '../../../api/_shared/aiHelp/supportLimits.js'

const sendIcon = (
  <svg className="support-send-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export default function SupportMessageComposer({
  id,
  value,
  onChange,
  onSubmit,
  chrome,
  language = 'en',
  busy = false,
  compact = false,
}) {
  const areaRef = useRef(null)

  useEffect(() => {
    const area = areaRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(300, area.scrollHeight + 2)}px`
  }, [value])

  function handleChange(event) {
    onChange(clipSupportMessage(event.target.value))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const text = value.trim()
    if (busy || !text || supportMessageLength(text) > SUPPORT_MESSAGE_MAX_CHARS) return
    await onSubmit(text)
  }

  return (
    <form className={compact ? 'support-composer support-composer-thread' : 'support-composer'} aria-label={chrome.messageLabel} onSubmit={handleSubmit}>
      <label className="sr-only" htmlFor={id}>{chrome.messageLabel}</label>
      <textarea
        id={id}
        ref={areaRef}
        value={value}
        disabled={busy}
        rows={compact ? 3 : 4}
        placeholder={chrome.writeHere}
        onChange={handleChange}
      />
      <div className="support-count">{formatSupportCharacterCount(value, language)}</div>
      <button className="support-send" type="submit" disabled={busy || !value.trim()}>
        {chrome.sendMessage}
        {sendIcon}
      </button>
    </form>
  )
}
