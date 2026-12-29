import { runningRelease } from '../../../services/appRelease.js'
import { BUG_MONITOR_GROUP_LIMIT, UNAVAILABLE_LABEL } from './adminOverviewData.js'
import { AdminPill } from './AdminParts.jsx'

// Resource, camera and startup views (Sprint 3). They show the AI Bug Monitor
// groups that already exist for these areas, read from the overview's single
// fetch, and list the signals that are not measured as not available. They do
// not change the camera, sound or update logic.

const SEVERITY = { high: { text: '▲ Hög', tone: 'red' }, medium: { text: '● Medel', tone: 'amber' }, low: { text: '○ Låg', tone: 'neutral' } }
const STATUS = { new: 'Ny', recurring: 'Återkommande', acknowledged: 'Kvitterad' }

const VIEWS = {
  camera: {
    intro: 'Felrapporter från kamerafunktionerna och kamerans resursskydd (Sprint 1).',
    pick: (bugs) => bugs.camera,
    missing: [
      ['Aktiva mediespår per kund', 'Samlas inte in på servern. Kamerans resursskydd stänger appens egna spår när vyn lämnas.'],
      ['Mikrofon', 'Ingen serverinsamling.'],
      ['Kamerans klickljud', 'Grundorsaken är ännu inte fastställd.'],
      ['Sound Diagnostics', 'Lokal felsökning på ägarens enhet. Inga ljudinspelningar sparas.'],
    ],
  },
  resources: {
    intro: 'Rapporterade resurs- och tidsgränsfel från appen. Visar inte all resursförbrukning.',
    pick: (bugs) => bugs.resources,
    missing: [
      ['Mobiltemperatur', 'Mäts inte.'],
      ['Timers, loopar och huvudtråd', 'Ingen löpande mätning på servern.'],
      ['Krascher och resursläckor', 'Upptäcks inte alltid. Endast rapporterade fel visas.'],
    ],
  },
  startup: {
    intro: 'Rapporterade start- och laddningsfel, till exempel efter ett versionsbyte.',
    pick: (bugs) => bugs.startup,
    missing: [
      ['Lyckade starter', 'Räknas inte.'],
      ['Uppdateringslogiken', 'Oförändrad i den här vyn.'],
    ],
  },
}

export default function AdminSignalView({ bugs, kind }) {
  const view = VIEWS[kind]
  const value = bugs?.value
  const groups = value ? view.pick(value) : []
  const version = runningRelease?.version || runningRelease?.buildId || ''
  return <section className="admin-v2__signals" aria-label={kind === 'camera' ? 'Kamera och ljud' : kind === 'startup' ? 'Start och uppdatering' : 'Resursförbrukning'}>
    <p className="admin-v2__note">{view.intro}</p>
    {kind === 'startup' ? <p className="admin-v2__note">{`Version som körs här: ${version || UNAVAILABLE_LABEL}`}</p> : null}
    {bugs?.state === 'failed' ? <p role="status">AI Bug Monitor kunde inte hämtas. {UNAVAILABLE_LABEL}.</p> : null}
    {!value && bugs?.state !== 'failed' ? <p role="status">Hämtar…</p> : null}
    {value ? <div className="admin-v2__sec-box">
      <h4>{`Rapporterade fel (${groups.length})`}</h4>
      {value.limited ? <p>{`Bland de ${BUG_MONITOR_GROUP_LIMIT} senaste felgrupperna.`}</p> : null}
      {groups.length === 0 ? <p>Inga rapporterade fel i hämtade grupper.</p> : groups.map((group) => <div className="admin-v2__sec-row" key={group.fingerprint}>
        <div><b>{`${group.feature} · ${group.errorType}`}</b><small>{`${STATUS[group.status] || group.status} · ${group.count} händelser · ${group.affectedCount} drabbade · version ${group.appVersion || 'okänd'}`}</small></div>
        <AdminPill text={(SEVERITY[group.severity] || SEVERITY.medium).text} tone={(SEVERITY[group.severity] || SEVERITY.medium).tone} />
      </div>)}
    </div> : null}
    <div className="admin-v2__sec-box">
      <h4>Signaler som inte mäts</h4>
      {view.missing.map(([label, detail]) => <div className="admin-v2__sec-row" key={label}><div><b>{label}</b><small>{detail}</small></div><AdminPill text={UNAVAILABLE_LABEL} tone="muted" /></div>)}
    </div>
  </section>
}
