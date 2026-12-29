import { MONITOR_ALERT_TO } from '../../../services/bugMonitor/monitorContract.js'
import { UNAVAILABLE_LABEL } from './adminOverviewData.js'
import { AdminPill } from './AdminParts.jsx'

// Automatic alerts (Sprint 3). Shows the alert setup from Sprint 2A as it is.
// It sends nothing and changes neither Resend, cron nor deduplication.

export default function AdminAlerts() {
  return <section className="admin-v2__signals" aria-label="Automatiska larm">
    <div className="admin-v2__sec-box">
      <h4>Mottagare</h4>
      {MONITOR_ALERT_TO.map((address) => <div className="admin-v2__sec-row" key={address}><div><b>{address}</b><small>Larm med hög prioritet</small></div><AdminPill text="Mottagare" tone="teal" /></div>)}
    </div>
    <div className="admin-v2__sec-box">
      <h4>Status</h4>
      <div className="admin-v2__sec-row"><div><b>Senast skickade larm</b><small>Sparas inte och kan därför inte visas.</small></div><AdminPill text={UNAVAILABLE_LABEL} tone="muted" /></div>
      <div className="admin-v2__sec-row"><div><b>Avduplicering</b><small>Befintlig cooldown och idempotens per felgrupp används.</small></div><AdminPill text="Oförändrad" tone="neutral" /></div>
      <div className="admin-v2__sec-row"><div><b>Provlarm</b><small>Skickas bara från Payment Monitoring efter en tydlig bekräftelse.</small></div><AdminPill text="Kräver bekräftelse" tone="amber" /></div>
    </div>
  </section>
}
