import { UNAVAILABLE_LABEL } from './adminOverviewData.js'

// Small building blocks for the admin overview (Sprint 3). A counter shows a
// number only when its source answered; while loading it says so, and a
// failed or missing source says "Ej tillgängligt" instead of zero.

export function AdminStat({ alert = false, label, note = '', onClick, state, value }) {
  const ready = state === 'ready' && Number.isFinite(value)
  const shown = ready ? String(value) : state === 'failed' ? '–' : '…'
  const status = ready ? '' : state === 'failed' ? UNAVAILABLE_LABEL : 'Hämtar…'
  const description = `${label}: ${ready ? value : status}${ready && note ? ` (${note})` : ''}`
  return <button type="button" className={`admin-v2__stat${alert && ready && value > 0 ? ' admin-v2__stat--alert' : ''}`} onClick={onClick} aria-label={description}>
    <strong>{alert && ready && value > 0 ? <span aria-hidden="true">▲ </span> : null}{shown}</strong>
    <span>{label}</span>
    <small>{ready ? note : status}</small>
  </button>
}

export function AdminSectionName({ note = '', title }) {
  return <div className="admin-v2__sectionname"><h4>{title}</h4>{note ? <small>{note}</small> : null}</div>
}

export function AdminPill({ text, tone = 'neutral' }) {
  return <span className={`admin-v2__pill admin-v2__pill--${tone}`}>{text}</span>
}

export function AdminNavRow({ icon, onClick, pill = null, sub, title }) {
  return <button type="button" className="admin-v2__nav" onClick={onClick} aria-label={`${title}. ${sub}${pill ? `. ${pill.text}` : ''}`}>
    <span className="admin-v2__mini" aria-hidden="true">{icon}</span>
    <span className="admin-v2__copy"><b>{title}</b><small>{sub}</small></span>
    {pill ? <AdminPill text={pill.text} tone={pill.tone} /> : null}
    <span className="admin-v2__arrow" aria-hidden="true">›</span>
  </button>
}
