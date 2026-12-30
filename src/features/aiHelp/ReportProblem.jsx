import { useEffect, useId, useRef, useState } from 'react'
import { CAMERA_HEAT_PROBLEMS } from '../../../api/_shared/aiHelp/problemReport.js'
import { SUPPORT_MESSAGE_MAX_CHARS } from '../../../api/_shared/aiHelp/supportLimits.js'
import { requestSupport } from './supportClient.js'
import { REPORT_PROBLEM_OPTIONS, REPORT_WHEN_OPTIONS, fill, reportProblemCopy } from './reportProblemCopy.js'
import { reportAppVersion, reportBrowser, reportRunMode } from './reportDiagnostics.js'
import { prepareScreenshot } from './reportScreenshot.js'

const EMPTY = { problem: '', when: '', description: '', deviceModel: '', osVersion: '' }

// Report a problem: a closed card in Customer Service. It creates an ordinary
// support request (shown under My messages) through the existing support API.
export default function ReportProblem({ language, onSent }) {
  const copy = reportProblemCopy(language)
  const id = useId()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [screenshot, setScreenshot] = useState(null)
  const [screenshotState, setScreenshotState] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [sent, setSent] = useState(false)
  const requestId = useRef(null)
  const fileInput = useRef(null)
  const fields = useRef({})
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])
  useEffect(() => () => { if (screenshot?.previewUrl) URL.revokeObjectURL(screenshot.previewUrl) }, [screenshot])

  const diagnostics = { appVersion: reportAppVersion(), runMode: reportRunMode(), browser: reportBrowser() }
  const details = [
    diagnostics.appVersion ? fill(copy.appVersion, { value: diagnostics.appVersion }) : '',
    copy.runModes[diagnostics.runMode],
    diagnostics.browser ? fill(copy.browser, { value: diagnostics.browser }) : '',
  ].filter(Boolean).join(', ')

  function change(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: '' }))
    setFailure('')
    setSent(false)
    // A changed report is a new request; an unchanged retry reuses its id.
    requestId.current = null
  }

  async function chooseScreenshot(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setScreenshotState('preparing')
    try {
      const prepared = await prepareScreenshot(file)
      if (!mounted.current) { URL.revokeObjectURL(prepared.previewUrl); return }
      setScreenshot(prepared)
      setScreenshotState('')
      requestId.current = null
      setSent(false)
    } catch (error) {
      if (mounted.current) setScreenshotState(error?.code === 'too_large' ? 'too_large' : 'error')
    }
  }

  function removeScreenshot() {
    setScreenshot(null)
    setScreenshotState('')
    requestId.current = null
    fileInput.current?.focus?.()
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const next = {
      problem: form.problem ? '' : copy.missingProblem,
      when: form.when ? '' : copy.missingWhen,
      description: form.description.trim() ? '' : copy.missingDescription,
    }
    setErrors(next)
    const firstInvalid = ['problem', 'when', 'description'].find((key) => next[key])
    if (firstInvalid) { fields.current[firstInvalid]?.focus?.(); return }
    requestId.current ||= crypto.randomUUID()
    setBusy(true)
    setFailure('')
    const result = await requestSupport({
      timeoutMs: 45000,
      command: {
        action: 'report',
        requestId: requestId.current,
        problem: form.problem,
        when: form.when,
        message: form.description.trim(),
        deviceModel: form.deviceModel.trim(),
        osVersion: form.osVersion.trim(),
        ...diagnostics,
        ...(screenshot ? { screenshot: { type: screenshot.type, data: screenshot.data } } : {}),
      },
    })
    if (!mounted.current) return
    setBusy(false)
    if (!result?.ok) {
      // Everything the customer filled in stays; the same request id is reused
      // on retry, so a report that did arrive is not created twice.
      setFailure(result?.code === 'RATE_LIMITED' ? copy.rateLimited : result?.code === 'SCREENSHOT_TOO_LARGE' ? copy.screenshotTooLarge : copy.sendFailed)
      return
    }
    requestId.current = null
    setForm(EMPTY)
    setScreenshot(null)
    setErrors({})
    setSent(true)
    onSent?.(result.ticket)
  }

  const showInfo = CAMERA_HEAT_PROBLEMS.includes(form.problem)
  const describedBy = (key, extra = '') => [errors[key] ? `${id}-${key}-error` : '', extra].filter(Boolean).join(' ') || undefined

  return (
    <details className="report-problem" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="report-problem-head">
        <span className="report-problem-copy">
          <strong>{copy.title}</strong>
          <span>{copy.summary}</span>
        </span>
        <svg className="support-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      {open ? (
        <form className="report-problem-body" noValidate onSubmit={submit}>
          <p className="report-problem-intro">{copy.intro}</p>
          <p className="report-problem-disclaimer">{copy.disclaimer}</p>

          <div className="report-field">
            <label htmlFor={`${id}-problem`}>{copy.problemLabel} <span aria-hidden="true">*</span><span className="report-visually-hidden"> ({copy.required})</span></label>
            <select
              id={`${id}-problem`}
              ref={(node) => { fields.current.problem = node }}
              value={form.problem}
              required
              aria-invalid={errors.problem ? 'true' : undefined}
              aria-describedby={describedBy('problem')}
              onChange={(event) => change('problem', event.target.value)}
            >
              <option value="" disabled>{copy.problemPlaceholder}</option>
              {REPORT_PROBLEM_OPTIONS.map((value) => <option key={value} value={value}>{copy.problems[value]}</option>)}
            </select>
            {errors.problem ? <p className="report-error" id={`${id}-problem-error`}>{errors.problem}</p> : null}
          </div>

          <div className="report-field">
            <label htmlFor={`${id}-when`}>{copy.whenLabel} <span aria-hidden="true">*</span><span className="report-visually-hidden"> ({copy.required})</span></label>
            <select
              id={`${id}-when`}
              ref={(node) => { fields.current.when = node }}
              value={form.when}
              required
              aria-invalid={errors.when ? 'true' : undefined}
              aria-describedby={describedBy('when')}
              onChange={(event) => change('when', event.target.value)}
            >
              <option value="" disabled>{copy.whenPlaceholder}</option>
              {REPORT_WHEN_OPTIONS.map((value) => <option key={value} value={value}>{copy.whens[value]}</option>)}
            </select>
            {errors.when ? <p className="report-error" id={`${id}-when-error`}>{errors.when}</p> : null}
          </div>

          <div className="report-field">
            <label htmlFor={`${id}-description`}>{copy.describeLabel} <span aria-hidden="true">*</span><span className="report-visually-hidden"> ({copy.required})</span></label>
            <textarea
              id={`${id}-description`}
              ref={(node) => { fields.current.description = node }}
              value={form.description}
              required
              rows={4}
              maxLength={SUPPORT_MESSAGE_MAX_CHARS}
              placeholder={copy.describePlaceholder}
              aria-invalid={errors.description ? 'true' : undefined}
              aria-describedby={describedBy('description')}
              onChange={(event) => change('description', event.target.value)}
            />
            {errors.description ? <p className="report-error" id={`${id}-description-error`}>{errors.description}</p> : null}
          </div>

          <fieldset className="report-fieldset">
            <legend>{copy.deviceHeading} <span className="report-optional">{copy.optional}</span></legend>
            <div className="report-field">
              <label htmlFor={`${id}-model`}>{copy.deviceModelLabel} <span className="report-optional">{copy.optional}</span></label>
              <input id={`${id}-model`} type="text" maxLength={80} autoComplete="off" placeholder={copy.deviceModelPlaceholder} value={form.deviceModel} onChange={(event) => change('deviceModel', event.target.value)} />
            </div>
            <div className="report-field">
              <label htmlFor={`${id}-os`}>{copy.osLabel} <span className="report-optional">{copy.optional}</span></label>
              <input id={`${id}-os`} type="text" maxLength={80} autoComplete="off" placeholder={copy.osPlaceholder} value={form.osVersion} onChange={(event) => change('osVersion', event.target.value)} />
            </div>
            {details ? <p className="report-included">{fill(copy.includedInfo, { details })}</p> : null}
          </fieldset>

          <div className="report-field">
            <span className="report-label" id={`${id}-shot-label`}>{copy.screenshotLabel} <span className="report-optional">{copy.optional}</span></span>
            {/* No capture attribute: the camera is never opened from here. */}
            <input
              ref={fileInput}
              className="report-visually-hidden"
              id={`${id}-shot`}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
              tabIndex={-1}
              aria-hidden="true"
              onChange={chooseScreenshot}
            />
            {screenshot ? (
              <div className="report-shot">
                <img src={screenshot.previewUrl} alt={copy.screenshotPreview} />
                <button type="button" className="report-shot-remove" onClick={removeScreenshot}>{copy.removeScreenshot}</button>
              </div>
            ) : (
              <button
                type="button"
                className="report-add-shot"
                aria-describedby={`${id}-shot-label ${id}-privacy`}
                disabled={screenshotState === 'preparing'}
                onClick={() => fileInput.current?.click()}
              >
                {screenshotState === 'preparing' ? copy.preparingScreenshot : copy.addScreenshot}
              </button>
            )}
            <p className="report-privacy" id={`${id}-privacy`}>{copy.privacyNote}</p>
            {screenshotState === 'error' || screenshotState === 'too_large' ? (
              <p className="report-error" role="alert">{screenshotState === 'too_large' ? copy.screenshotTooLarge : copy.screenshotError}</p>
            ) : null}
          </div>

          {showInfo ? (
            <aside className="report-info" aria-label={copy.infoTitle}>
              <strong>{copy.infoTitle}</strong>
              <p>{copy.infoText}</p>
            </aside>
          ) : null}

          {failure ? <p className="report-failure" role="alert">{failure}</p> : null}

          <button type="submit" className="report-send" disabled={busy} aria-busy={busy ? 'true' : undefined}>
            {busy ? <><span className="report-spinner" aria-hidden="true" />{copy.sending}</> : copy.send}
          </button>

          {sent ? (
            <div className="support-sent report-sent" role="status">
              <svg className="support-sent-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.7 2.7L16 9.8" /></svg>
              <div>
                <strong>{copy.sentTitle}</strong>
                <span>{copy.sentText}</span>
              </div>
            </div>
          ) : null}
        </form>
      ) : null}
    </details>
  )
}

// A screenshot attached to a support request, fetched only when opened, for
// the ticket's owner or an admin. The image is kept in memory and released
// when hidden.
export function SupportScreenshot({ attachment, admin = false, language }) {
  const copy = reportProblemCopy(language)
  const [state, setState] = useState('closed')
  const [url, setUrl] = useState('')
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  if (!attachment?.id) return null
  async function show() {
    setState('loading')
    const result = await requestSupport({ admin, query: { attachment: attachment.id } })
    if (!result?.ok || typeof result.data !== 'string') { setState('error'); return }
    try {
      const bytes = Uint8Array.from(atob(result.data), (char) => char.charCodeAt(0))
      setUrl(URL.createObjectURL(new Blob([bytes], { type: result.contentType })))
      setState('open')
    } catch {
      setState('error')
    }
  }
  function hide() {
    if (url) URL.revokeObjectURL(url)
    setUrl('')
    setState('closed')
  }
  return (
    <div className="support-screenshot">
      {state === 'open'
        ? <button type="button" className="secondary-button" onClick={hide}>{copy.hideScreenshot}</button>
        : <button type="button" className="secondary-button" disabled={state === 'loading'} onClick={() => { void show() }}>{state === 'loading' ? copy.loadingScreenshot : copy.viewScreenshot}</button>}
      {state === 'error' ? <p role="alert">{copy.screenshotUnavailable}</p> : null}
      {state === 'open' && url ? <img src={url} alt={copy.screenshotLabel} /> : null}
    </div>
  )
}

// Report details for admins. A report is the customer's observation, not a
// verified technical fault; verified faults are only in the AI Bug Monitor.
export function SupportReportDetails({ report, attachment }) {
  if (!report?.problem && !attachment) return null
  const copy = reportProblemCopy('en')
  const runModes = { pwa: 'Installerad app (PWA)', browser: 'Webbläsare', unknown: 'Okänt' }
  const rows = report ? [
    ['Problem', copy.problems[report.problem] || report.problem],
    ['När', copy.whens[report.when] || report.when],
    ['Mobilmodell', report.deviceModel],
    ['Operativsystem', report.osVersion],
    ['Appversion', report.appVersion],
    ['Körläge', runModes[report.runMode] || report.runMode],
    ['Webbläsare', report.browser],
  ].filter(([, value]) => value) : []
  return (
    <div className="support-report-details">
      {report ? <p><strong>Kundrapporterad observation</strong> – inte ett verifierat tekniskt fel.</p> : null}
      {rows.length ? <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null}
      <SupportScreenshot admin attachment={attachment} language="sv" />
    </div>
  )
}
