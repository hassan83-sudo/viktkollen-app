import { useState } from 'react'
import { requestSupport } from '../../features/aiHelp/supportClient.js'
import './MoreScansRequest.css'

const CONFIRMATION = 'Your request has been sent. We will get back to you as soon as possible.'

function requestMessage(scans, note) {
  return `Requested scans: ${scans}\n\n${note}`.trim()
}

export default function MoreScansRequest({
  buttonLabel = 'Request more scans',
  description = 'If you need more scans than our current plans offer, send us a request.',
  isAuthenticated = false,
  onOpenSupport = null,
  title = 'Need more scans?',
}) {
  const [open, setOpen] = useState(false)
  const [scans, setScans] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [sent, setSent] = useState(false)

  if (!isAuthenticated) return null

  async function send(event) {
    event.preventDefault()
    const count = Number.parseInt(String(scans).trim(), 10)
    const message = requestMessage(count, String(note).trim())
    if (!Number.isInteger(count) || count < 1 || count > 100000 || !String(note).trim()) {
      setStatus('Enter how many scans you need and a short message.')
      return
    }
    if (busy) return
    setBusy(true)
    setStatus('')
    const result = await requestSupport({
      command: {
        action: 'create',
        requestId: crypto.randomUUID(),
        category: 'request_more_scans',
        message,
      },
    })
    setBusy(false)
    if (!result.ok) {
      setStatus(result.code === 'RATE_LIMITED' ? 'Too many requests. Wait and try again.' : 'The request could not be sent. Please try again.')
      return
    }
    setOpen(false)
    setScans('')
    setNote('')
    setStatus(CONFIRMATION)
    setSent(true)
  }

  return (
    <div className="app-information more-scans-request" aria-label={title || 'Need more scans?'}>
      {title ? <h3>{title}</h3> : null}
      {description ? <p>{description}</p> : null}
      {!open ? (
        <button type="button" className="secondary-button" onClick={() => { setOpen(true); setStatus(''); setSent(false) }}>
          {buttonLabel}
        </button>
      ) : (
        <form onSubmit={send}>
          <label className="field">
            <span>How many scans do you need?</span>
            <input
              inputMode="numeric"
              min="1"
              max="100000"
              onChange={(event) => setScans(event.target.value)}
              required
              type="number"
              value={scans}
            />
          </label>
          <label className="field">
            <span>Message</span>
            <textarea
              maxLength={1800}
              onChange={(event) => setNote(event.target.value)}
              required
              value={note}
            />
          </label>
          <button className="secondary-button" disabled={busy} type="submit">Send request</button>
        </form>
      )}
      {status ? <p role="status">{status}</p> : null}
      {sent && onOpenSupport ? (
        <>
          <p>You can follow your request and our reply under Customer service.</p>
          <button type="button" className="secondary-button" onClick={onOpenSupport}>Open Customer service</button>
        </>
      ) : null}
    </div>
  )
}
