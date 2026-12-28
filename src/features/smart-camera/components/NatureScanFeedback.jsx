import { useId, useRef, useState } from 'react'
import { submitTestFeedback } from '../../testFeedback/testFeedbackClient.js'
import './NatureScanFeedback.css'

const choices = [
  { label: 'Yes, correct', category: 'other', rating: 'very_good' },
  { label: 'No, incorrect', category: 'wrong_result', rating: 'poor' },
  { label: 'Not sure', category: 'other', rating: null },
  { label: 'Could not identify', category: 'not_working', rating: 'not_at_all' },
  { label: 'Other issue', category: 'other', rating: null },
]

function clip(value, max) {
  return String(value || '').slice(0, max)
}

function referenceSourceLabel(reference) {
  if (!reference) return ''
  if (reference.ok === false && reference.reason) return 'Reference outcome: ' + clip(reference.reason, 80)
  const url = String(reference.image?.sourceUrl || reference.sourceUrl || '')
  if (/gbif\.org/i.test(url)) return 'Reference source: GBIF'
  if (/inaturalist/i.test(url)) return 'Reference source: iNaturalist'
  if (/wikimedia|commons\.wikimedia/i.test(url)) return 'Reference source: Wikimedia Commons'
  if (reference.ok) return 'Reference source: recorded'
  return ''
}

export default function NatureScanFeedback({ context, reference = null }) {
  const group = useId()
  const requestId = useRef(null)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState('')
  const [comment, setComment] = useState('')
  const [status, setStatus] = useState('idle')

  function edit(setter, value) {
    setter(value)
    requestId.current = null
    setStatus('idle')
  }

  async function send(event) {
    event.preventDefault()
    if (inFlight.current || !choice || status === 'sent') return
    const selected = choices.find((item) => item.label === choice)
    if (!selected) return
    inFlight.current = true
    setStatus('sending')
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID()
      const result = context.result
      const analysisModel = clip(context.analysisModel, 80)
      const details = [
        'Nature scan feedback',
        'Answer: ' + choice,
        'Result: ' + clip(result?.state || 'failed', 100),
        'Category: ' + clip(result?.category || result?.kind || 'unknown', 100),
        'Identification: ' + clip(result?.name || 'none', 180),
        'Scientific name: ' + clip(result?.latin || 'none', 180),
        analysisModel ? 'AI model: ' + analysisModel : '',
        referenceSourceLabel(reference),
        'Analysis time: ' + (context.elapsedMs / 1000).toFixed(1) + ' s',
        context.timing?.attemptId ? 'Scan timing ID: ' + context.timing.attemptId : '',
        context.timing?.marks ? 'Scan timings (ms): ' + JSON.stringify(context.timing.marks) : '',
        comment.trim() ? 'Customer comment: ' + comment.trim() : '',
      ].filter(Boolean).join('\n')
      const outcome = await submitTestFeedback({
        requestId: requestId.current,
        appVersion: String(import.meta.env.VITE_APP_VERSION || ''),
        features: ['other'],
        category: selected.category,
        rating: selected.rating,
        comment: details,
      })
      setStatus(outcome.ok ? 'sent' : outcome.code === 'RATE_LIMITED' ? 'limited' : 'error')
      if (outcome.ok) setOpen(false)
    } catch {
      setStatus('error')
    } finally {
      inFlight.current = false
    }
  }

  return (
    <section className="nature-scan-feedback">
      {status === 'sent' ? (
        <p role="status">Thank you for your feedback.</p>
      ) : (
        <>
          <button type="button" className="nature-feedback-toggle" aria-expanded={open} aria-controls={group} onClick={() => setOpen(!open)}>
            <span>Was this identification correct?</span>
            <span aria-hidden="true">{open ? '⌃' : '⌄'}</span>
          </button>
          {open && (
            <form id={group} onSubmit={send}>
              <fieldset disabled={status === 'sending'}>
                <legend className="nature-feedback-sr">Select feedback</legend>
                <div className="nature-feedback-choices">
                  {choices.map(({ label }) => (
                    <label key={label} className="nature-feedback-choice">
                      <input type="radio" name={group} value={label} checked={choice === label} onChange={() => edit(setChoice, label)} />
                      {label}
                    </label>
                  ))}
                </div>
                <label className="nature-feedback-comment">Additional details (optional)
                  <textarea rows={3} maxLength={2000} value={comment} onChange={(event) => edit(setComment, event.target.value)} placeholder="Tell us what happened..." />
                </label>
                <small>Feedback includes identification details and timing diagnostics, but no photo. Please do not include personal information.</small>
                <button className="nature-feedback-submit" type="submit" disabled={!choice || status === 'sending'}>{status === 'sending' ? 'Sending…' : 'Submit feedback'}</button>
              </fieldset>
              {status === 'error' && <p role="alert">Could not send feedback. Please try again.</p>}
              {status === 'limited' && <p role="alert">Daily feedback limit reached. Please try again tomorrow.</p>}
            </form>
          )}
        </>
      )}
    </section>
  )
}
