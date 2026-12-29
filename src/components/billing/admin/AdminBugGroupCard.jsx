import { AdminPill } from './AdminParts.jsx'
import { formatAdminTime } from './adminOverviewData.js'
import {
  BUG_CLASSIFICATION,
  BUG_SEVERITY,
  BUG_SOURCE,
  BUG_STATUS,
  bugGroupDescription,
  bugGroupTitle,
  knownValue,
} from './bugGroupText.js'

// One AI Bug Monitor group as a compact V2 card (Sprint 3). Date and app
// version are shown only when the monitor sent them.
export default function AdminBugGroupCard({ group, onInvestigate, investigation }) {
  const severity = BUG_SEVERITY[group.severity] || BUG_SEVERITY.medium
  const status = BUG_STATUS[group.status] || knownValue(group.status)
  const latest = formatAdminTime(group.latestAt)
  const version = knownValue(group.appVersion)
  const count = Number(group.count) || 0
  const affected = Number(group.affectedCount) || 0
  const details = [
    ['Felgrupp', knownValue(group.fingerprint)],
    ['Feltyp', knownValue(group.errorType)],
    ['Funktion', knownValue(group.feature)],
    ['Klassning', BUG_CLASSIFICATION[group.classification] || ''],
    ['Källa', BUG_SOURCE[group.source] || ''],
    ['Webbläsare', knownValue(group.browser)],
    ['System', knownValue(group.os)],
    ['AI-kvalitet', knownValue(group.accuracyStatus)],
  ].filter(([, value]) => value)
  const plan = investigation?.plan
  const title = bugGroupTitle(group)
  return <article className="admin-v2__bug" aria-label={title}>
    <div className="admin-v2__bug-head">
      <div>
        <h4>{title}</h4>
        <p>{bugGroupDescription(group)}</p>
      </div>
      <div className="admin-v2__bug-pills">
        <AdminPill text={severity.text} tone={severity.tone} />
        {status ? <AdminPill text={status} tone="neutral" /> : null}
      </div>
    </div>
    <dl className="admin-v2__bug-facts">
      <div><dt>Händelser</dt><dd>{count}</dd></div>
      <div><dt>Drabbade</dt><dd>{affected}</dd></div>
      {latest ? <div><dt>Senast</dt><dd>{latest}</dd></div> : null}
      {version ? <div><dt>Appversion</dt><dd>{version}</dd></div> : null}
    </dl>
    {onInvestigate ? <div className="admin-v2__bug-actions">
      <button type="button" className="admin-v2__small-button" onClick={() => onInvestigate(group.fingerprint)} disabled={investigation?.state === 'loading'} aria-label={`Undersök fel: ${title}`}>
        {investigation?.state === 'loading' ? 'Förbereder…' : 'Undersök fel'}
      </button>
      {investigation?.state === 'failed' ? <span role="status">Undersökningen kunde inte förberedas.</span> : null}
    </div> : null}
    <details className="admin-v2__bug-details" open={Boolean(plan) || undefined}>
      <summary>Tekniska detaljer</summary>
      {details.length ? <dl>{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null}
      {plan?.proposal ? <div className="admin-v2__bug-plan">
        <p><b>Förslag till undersökning</b></p>
        <p>{`Gren ${plan.proposal.branch}`}</p>
        {plan.proposal.suggestedChange ? <p>{plan.proposal.suggestedChange}</p> : null}
        {Array.isArray(plan.proposal.tests) && plan.proposal.tests.length ? <p>{`Test ${plan.proposal.tests.join(', ')}`}</p> : null}
        <p>Merge, produktionsdeploy och databasändring körs inte. De kräver ett senare godkännande.</p>
      </div> : null}
    </details>
  </article>
}
