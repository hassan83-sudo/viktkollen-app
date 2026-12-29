import { MONITOR_ALERT_TO } from '../../../services/bugMonitor/monitorContract.js'
import { REGISTRATION_SIGNALS, SECURITY_EVENT_LIMIT, UNAVAILABLE_LABEL, formatAdminTime } from './adminOverviewData.js'
import { AdminPill } from './AdminParts.jsx'

// Security & Abuse Monitoring (Sprint 3). Shows only what the existing
// Security Center returns. Every signal without a verified source is listed
// as not available, and the prepared disposable-email hook is shown as not
// active. No IP addresses or identities are shown here.

const STATE_LEGEND = [
  { tone: 'red', text: 'Blockerat', note: 'Nekad av en verifierad serverregel' },
  { tone: 'amber', text: 'Misstänkt', note: 'Mönster att granska, inte bevis' },
  { tone: 'teal', text: 'Bekräftat', note: 'Bekräftad säkerhetshändelse efter granskning' },
  { tone: 'muted', text: UNAVAILABLE_LABEL, note: 'Ingen verifierad datakälla' },
]

function Row({ label, detail, pill }) {
  return <div className="admin-v2__sec-row"><div><b>{label}</b><small>{detail}</small></div><AdminPill text={pill.text} tone={pill.tone} /></div>
}

// Plain explanation of what the counters contain (Sprint 3, point 7).
function countExplanation(value) {
  const span = value.from && value.to ? ` från ${formatAdminTime(value.from)} till ${formatAdminTime(value.to)}` : ''
  const scope = value.limited ? `de ${value.rows} senaste händelseraderna (fler än ${SECURITY_EVENT_LIMIT} hämtas inte)` : `${value.rows} hämtade händelserader`
  return `Totalt ${value.blockedTotal} avvisade anrop i ${scope}${span}. En rad samlar upprepade anrop av samma typ inom 60 sekunder. Svaret 429 betyder att servern avvisade för täta AI-anrop eller att AI-kvoten var slut. Det är ett normalt skydd och inte bevis på attack. Preview och Production delar databas, så anrop från Preview räknas också.`
}

export default function AdminSecurityAbuse({ security }) {
  const value = security?.value
  const state = security?.state
  const failed = state === 'failed'
  const loading = !value && !failed
  const metric = (number) => (value ? String(number) : failed ? '–' : '…')
  const metricNote = value ? (value.limited ? `bland de ${SECURITY_EVENT_LIMIT} senaste händelserna` : 'bland hämtade händelser') : failed ? 'Ej tillgängligt – kunde inte hämtas' : 'Hämtar…'

  return <section className="admin-v2__security" aria-label="Security och Abuse Monitoring">
    <div className="admin-v2__sec-metrics" role="group" aria-label="Säkerhetsräknare">
      <div className="admin-v2__stat admin-v2__stat--static"><strong>{metric(value?.rateLimited)}</strong><span>Anropsgräns eller kvot (429)</span><small>{value ? 'för täta anrop eller slut på AI-kvot' : metricNote}</small></div>
      <div className="admin-v2__stat admin-v2__stat--static"><strong>{metric(value?.deniedTotal)}</strong><span>Nekad åtkomst</span><small>{value ? 'premium, annat konto och kvot' : metricNote}</small></div>
      <div className="admin-v2__stat admin-v2__stat--static"><strong>–</strong><span>Misstänkta mönster</span><small>{UNAVAILABLE_LABEL} – ingen datakälla</small></div>
    </div>

    {value ? <p className="admin-v2__note admin-v2__count-note" role="note">{countExplanation(value)}</p> : null}

    <div className="admin-v2__legend" role="list" aria-label="Förklaring">
      {STATE_LEGEND.map((item) => <span role="listitem" key={item.text}><AdminPill text={item.text} tone={item.tone} /> {item.note}</span>)}
    </div>

    <div className="admin-v2__sec-grid">
      <div className="admin-v2__sec-box">
        <h4>Registreringsskydd & gratisperioder</h4>
        <p>Endast verifierade källor visas.</p>
        {REGISTRATION_SIGNALS.map((signal) => <Row key={signal.id} label={signal.label} detail={signal.note} pill={signal.state === 'prepared' ? { text: 'Ej aktiv', tone: 'muted' } : { text: UNAVAILABLE_LABEL, tone: 'muted' }} />)}
      </div>
      <div className="admin-v2__sec-box">
        <h4>Säkerhetshändelser</h4>
        <p>Från befintligt Security Center.</p>
        {loading ? <p role="status">Hämtar säkerhetshändelser…</p> : null}
        {failed ? <p role="status">Säkerhetshändelserna kunde inte hämtas. Inga värden visas.</p> : null}
        {value ? value.blocked.map((item) => <Row key={item.type} label={item.label} detail={item.count ? `${item.count} ${item.type === 'API_RATE_LIMITED' ? 'avvisade anrop' : 'försök'}${item.latest ? ` · senast ${formatAdminTime(item.latest)}` : ''}` : 'Inga registrerade försök bland hämtade händelser'} pill={item.count ? { text: 'Blockerad', tone: 'red' } : { text: '0 hämtade', tone: 'neutral' }} />) : null}
        {value ? value.withoutSource.map((item) => <Row key={item.type} label={item.label} detail={item.available ? `${item.count} händelser${item.latest ? ` · senast ${formatAdminTime(item.latest)}` : ''}` : 'Ingen verifierad datakälla'} pill={item.available ? { text: 'Misstänkt', tone: 'amber' } : { text: UNAVAILABLE_LABEL, tone: 'muted' }} />) : null}
        <Row label="Bekräftade säkerhetshändelser" detail="Ingen granskning registreras ännu" pill={{ text: UNAVAILABLE_LABEL, tone: 'muted' }} />
      </div>
    </div>

    <div className="admin-v2__sec-box admin-v2__sec-box--alerts">
      <h4>Automatiska säkerhetslarm</h4>
      <Row label="Mottagare" detail={MONITOR_ALERT_TO.join(' · ')} pill={{ text: `${MONITOR_ALERT_TO.length} mottagare`, tone: 'teal' }} />
      <Row label="Senast skickade larm" detail="Sparas inte och kan därför inte visas" pill={{ text: UNAVAILABLE_LABEL, tone: 'muted' }} />
    </div>

    <p className="admin-v2__assessment"><b>Bedömning:</b> Delat nätverk eller flera legitima konton är inte bevis på missbruk. Misstänkta mönster granskas manuellt. Ingen automatisk blockering sker på grund av IP-adress, delat nätverk eller misstanke.</p>
  </section>
}
