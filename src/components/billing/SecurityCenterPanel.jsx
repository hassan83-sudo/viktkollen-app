import { useEffect, useState } from 'react'

const LABELS = {
  AUTH_FAILURE_BURST: 'Upprepade inloggningsfel',
  QUOTA_BYPASS_ATTEMPT: 'Misstänkt kvotförsök',
  PREMIUM_ACCESS_DENIED: 'Premiumåtkomst nekad',
  BILLING_TAMPER_ATTEMPT: 'Misstänkt betalningsmanipulation',
  CROSS_USER_ACCESS_DENIED: 'Åtkomst till annat konto nekad',
  AI_USAGE_SPIKE: 'Ovanligt hög AI-användning',
  API_RATE_LIMITED: 'Anropsgräns eller kvot (429)',
  MONITORING_UNAVAILABLE: 'Övervakningen otillgänglig',
  DISPOSABLE_SIGNUP_BLOCKED: 'Registrering med engångsmejl blockerad',
}

// Display wording only (Sprint 3): the same events, labelled the way the
// Security & Abuse view above describes them.
const SEVERITY_LABELS = { critical: 'Kritisk', high: 'Hög', low: 'Låg', medium: 'Medel' }
const SERVER_RULE_TYPES = new Set(['API_RATE_LIMITED', 'PREMIUM_ACCESS_DENIED', 'CROSS_USER_ACCESS_DENIED', 'QUOTA_BYPASS_ATTEMPT', 'DISPOSABLE_SIGNUP_BLOCKED'])

function eventTime(event) {
  const value = event.last_seen_at || event.occurred_at || event.timestamp
  const date = new Date(value)
  return value && !Number.isNaN(date.getTime()) ? date.toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'okänd tid'
}

export default function SecurityCenterPanel({ token }) {
  const [events, setEvents] = useState([])
  const [state, setState] = useState('loading')
  const [updated, setUpdated] = useState('')

  useEffect(() => {
    if (!token) return undefined
    let active = true
    async function refresh() {
      try {
        const response = await fetch('/api/security-center', {
          headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store',
        })
        if (!response.ok) throw new Error('unavailable')
        const payload = await response.json()
        if (!payload.ok || !Array.isArray(payload.events)) throw new Error('unavailable')
        if (!active) return
        setEvents(payload.events)
        setUpdated(new Date().toLocaleTimeString('sv-SE'))
        setState('ready')
      } catch {
        if (active) setState('unavailable')
      }
    }
    void refresh()
    const timer = setInterval(() => { void refresh() }, 30000)
    return () => { active = false; clearInterval(timer) }
  }, [token])

  return (
    <section aria-label="Säkerhetscentral">
      <h3>Säkerhetscentral</h3>
      <p>Serverhändelser, uppdateras var 30:e sekund när sidan är öppen. Allvarliga bekräftade händelser mejlas även när panelen är stängd.</p>
      {state === 'loading' && <p>Hämtar säkerhetshändelser…</p>}
      {state === 'unavailable' && <p role="alert">Säkerhetsövervakningen kan inte läsas. Kontrollera databas och logginsamling.</p>}
      {state === 'ready' && (
        <>
          <p>Senast hämtad: {updated}. {events.length} senaste händelser.</p>
          {events.length === 0 ? <p>Inga registrerade händelser. Detta bekräftar inte att alla säkerhetskontroller är aktiva.</p> : (
            <ul>
              {events.map((event, index) => (
                <li key={event.id || index}>
                  <strong>{LABELS[event.type] || 'Säkerhetshändelse'}</strong>
                  {' · '}{SERVER_RULE_TYPES.has(event.type) ? 'Avvisat av serverregel' : 'Misstänkt händelse'}
                  {' · '}{SEVERITY_LABELS[event.severity] || 'okänd nivå'}
                  {' · '}{event.feature === 'api' ? 'Server-API' : event.feature || 'okänd funktion'}
                  {' · '}{eventTime(event)}
                  {Number(event.event_count) > 1 ? ` · ${Number(event.event_count)} gånger` : ''}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
