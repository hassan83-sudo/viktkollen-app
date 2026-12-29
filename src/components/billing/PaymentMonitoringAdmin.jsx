import { useCallback, useEffect, useState } from 'react'

const STATUS_LABELS = Object.freeze({ open: 'Open', investigating: 'Investigating', resolved: 'Resolved' })
const EMAIL_STATE_LABELS = { pending: 'Väntar', sending: 'Skickas', failed: 'Misslyckades' }
const SEVERITY_LABELS = Object.freeze({ critical: 'Kritisk', warning: 'Varning', info: 'Info' })
const PAYMENT_STATUSES = Object.freeze(['PAID', 'FAILED', 'EXPIRED', 'PENDING', 'NOT_STARTED', 'PROCESSING', 'RESERVED', 'TEST'])

function formatTime(value) {
  if (!value) return '–'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '–' : date.toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })
}

function formatAmount(minor, currency) {
  if (!Number.isFinite(Number(minor)) || minor === null || !currency) return '–'
  return `${(Number(minor) / 100).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
}

/**
 * Payment Monitoring (billing_admin): payment problems found by the server-side
 * monitor, with status, filters, last runs and a synthetic test alert.
 * Read-only towards payments; the server never returns card data or tokens.
 */
export default function PaymentMonitoringAdmin({ token, fetcher = fetch }) {
  const [filters, setFilters] = useState({ from: '', to: '', status: '', severity: '', payment_status: '' })
  const [state, setState] = useState({ status: 'loading', data: null })
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  // Sprint 3 (29 Dec 2026): a real test alert is only sent after an explicit confirmation.
  const [confirmTestAlert, setConfirmTestAlert] = useState(false)

  const request = useCallback((init = {}) => {
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value))
    const url = init.method === 'POST' ? '/api/billing/payment-monitor-admin' : `/api/billing/payment-monitor-admin?${query}`
    return fetcher(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    }).then(async (response) => ({ response, payload: await response.json().catch(() => null) }))
  }, [fetcher, filters, token])

  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    request()
      .then(({ response, payload }) => {
        if (cancelled) return
        if (!response.ok || payload?.ok !== true) setState({ status: 'unavailable', data: null })
        else setState({ status: 'ready', data: payload })
      })
      .catch(() => { if (!cancelled) setState({ status: 'unavailable', data: null }) })
    return () => { cancelled = true }
  }, [request, reloadKey, token])

  async function post(action, extra = {}) {
    setBusy(action)
    setNotice('')
    try {
      const { response, payload } = await request({ method: 'POST', body: JSON.stringify({ action, ...extra }) })
      if (!response.ok || payload?.ok !== true) {
        setNotice(`Åtgärden misslyckades (${payload?.error?.code || response.status}).`)
      } else if (action === 'test_alert') {
        const email = payload.email
        setNotice(email?.messageId
          ? `Testlarm skapat och mejl skickat via Resend (id ${email.messageId}).`
          : `Testlarm skapat. Mejl skickades inte${payload.missing?.length ? `: saknar ${payload.missing.join(', ')}` : email?.error ? ` (${email.error})` : ''}.`)
      } else if (action === 'run_now') {
        setNotice(`Kontroll klar: ${payload.checked?.inserted ?? 0} nya händelser, ${payload.checked?.alertsSent ?? 0} mejl skickade.`)
      }
      setReloadKey((value) => value + 1)
    } catch {
      setNotice('Åtgärden misslyckades.')
    } finally {
      setBusy('')
    }
  }

  if (!token) return null
  const data = state.data
  const incidents = data?.incidents || []
  const lastRun = data?.runs?.[0]

  return (
    <section className="admin-panel__sales admin-panel__payment-monitor" aria-labelledby="payment-monitor-title">
      <h4 id="payment-monitor-title">Payment Monitoring</h4>
      <p className="admin-panel__muted">
        Kontrolleras automatiskt var 5:e minut på servern, även när adminpanelen är stängd. Inga abonnemang ändras och inga återbetalningar eller debiteringar görs automatiskt.
      </p>
      {data ? (
        <dl className="admin-panel__payment-monitor-status">
          <div><dt>Senaste kontroll</dt><dd>{lastRun ? `${formatTime(lastRun.finished_at || lastRun.started_at)} – ${lastRun.ok === false ? `fel (${lastRun.error_code || 'okänt'})` : lastRun.ok ? 'OK' : 'pågår'}` : 'Ingen ännu'}</dd></div>
          <div><dt>Förnyelsearbetare</dt><dd>{data.renewalWorker?.schedule}{data.renewalWorker?.lastAttempt ? ` · senaste försök ${formatTime(data.renewalWorker.lastAttempt.at)} (${data.renewalWorker.lastAttempt.status})` : ''}</dd></div>
          <div><dt>E-postlarm</dt><dd>{data.alerts?.configured ? 'Aktiva via Resend' : `Ej konfigurerade – saknar ${(data.alerts?.missing || []).join(', ')}`}</dd></div>
        </dl>
      ) : null}
      <div className="admin-panel__sales-filters">
        <label>Från<input type="date" value={filters.from} onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))} /></label>
        <label>Till<input type="date" value={filters.to} onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))} /></label>
        <label>Betalningsstatus
          <select value={filters.payment_status} onChange={(event) => setFilters((current) => ({ ...current, payment_status: event.target.value }))}>
            <option value="">Alla</option>
            {PAYMENT_STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>Allvarlighetsgrad
          <select value={filters.severity} onChange={(event) => setFilters((current) => ({ ...current, severity: event.target.value }))}>
            <option value="">Alla</option>
            {Object.entries(SEVERITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Ärendestatus
          <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
            <option value="">Alla</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="admin-panel__payment-monitor-actions">
        <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={() => post('run_now')}>{busy === 'run_now' ? 'Kontrollerar…' : 'Kontrollera nu'}</button>
        <button type="button" className="secondary-button" disabled={Boolean(busy) || confirmTestAlert} onClick={() => setConfirmTestAlert(true)}>{busy === 'test_alert' ? 'Skickar…' : 'Skicka syntetiskt testlarm'}</button>
      </div>
      {confirmTestAlert ? <div className="admin-panel__confirm" role="alertdialog" aria-labelledby="payment-test-alert-title" aria-describedby="payment-test-alert-text">
        <strong id="payment-test-alert-title">Skicka ett verkligt provlarm?</strong>
        <p id="payment-test-alert-text">Ett syntetiskt testlarm skapas och ett riktigt mejl skickas via Resend till de konfigurerade larmmottagarna.</p>
        <div className="admin-panel__payment-monitor-actions">
          <button type="button" className="secondary-button" onClick={() => { setConfirmTestAlert(false); void post('test_alert') }}>Ja, skicka provlarmet</button>
          <button type="button" className="secondary-button" onClick={() => setConfirmTestAlert(false)} autoFocus>Avbryt</button>
        </div>
      </div> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {state.status === 'loading' ? <p role="status">Laddar…</p> : null}
      {state.status === 'unavailable' ? <p role="alert">Betalningsövervakningen kunde inte läsas.</p> : null}
      {state.status === 'ready' && !incidents.length ? <p>Inga händelser för valt filter.</p> : null}
      {incidents.length ? (
        <div className="admin-panel__table-scroll">
          <table className="admin-panel__payment-monitor-table">
            <thead>
              <tr><th>Tid</th><th>Händelse</th><th>Grad</th><th>Köpnummer</th><th>Belopp</th><th>Felkod</th><th>Betalning</th><th>Mejl</th><th>Status</th></tr>
            </thead>
            <tbody>
              {incidents.map((item) => (
                <tr key={item.incidentId} className={`is-${item.severity}`}>
                  <td>{formatTime(item.occurredAt)}</td>
                  <td>
                    <strong>{item.title}</strong>{item.synthetic ? ' (test)' : ''}
                    <br /><small>{item.category === 'technical' ? 'Tekniskt fel' : 'Kundhändelse'}{item.accountRef ? ` · konto ${item.accountRef}…` : ''}</small>
                    {item.detail ? <><br /><small>{item.detail}</small></> : null}
                  </td>
                  <td>{SEVERITY_LABELS[item.severity] || item.severity}</td>
                  <td>{item.purchaseRef || '–'}</td>
                  <td>{formatAmount(item.amountMinor, item.currency)}</td>
                  <td>{item.errorCode || '–'}</td>
                  <td>{item.paymentStatus || '–'}</td>
                  <td>{item.email ? (item.email.state === 'sent' ? `Skickat ${formatTime(item.email.sentAt)}` : (EMAIL_STATE_LABELS[item.email.state] || item.email.state)) : '–'}</td>
                  <td>
                    <select aria-label={`Status för ${item.title}`} value={item.status} disabled={Boolean(busy)} onChange={(event) => post('set_status', { incidentId: item.incidentId, status: event.target.value })}>
                      {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}
