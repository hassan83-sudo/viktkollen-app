// Admin overview data (Sprint 3, 29 Dec 2026). Pure helpers that turn the
// responses of the existing admin APIs into the numbers the overview shows.
// A value is a number only when a verified source returned it; otherwise it
// is null and the overview shows "Ej tillgängligt". Nothing here fetches.

export const UNAVAILABLE_LABEL = 'Ej tillgängligt'
export const BUG_MONITOR_GROUP_LIMIT = 40
export const NATURE_REPORT_LIMIT = 500
export const SECURITY_EVENT_LIMIT = 50
export const SUPPORT_PAGE_SIZE = 50

const OPEN_STATUSES = ['open', 'in_progress']

// Technical requests (customer problem reports included) have their own
// queue, ordered by priority and age. Each ticket is listed once, even if a
// response ever carried it in more than one queue.
export function ticketsWithLane(data) {
  if (data?.queues) {
    const seen = new Set()
    return [
      ...(data.queues.technical?.tickets || []).map((ticket) => ({ ...ticket, lane: 'technical' })),
      ...(data.queues.paid?.tickets || []).map((ticket) => ({ ...ticket, lane: 'paid' })),
      ...(data.queues.free?.tickets || []).map((ticket) => ({ ...ticket, lane: 'free' })),
    ].filter((ticket) => {
      if (!ticket?.id) return true
      if (seen.has(ticket.id)) return false
      seen.add(ticket.id)
      return true
    })
  }
  return (data?.tickets || []).map((ticket) => ({ ...ticket, lane: 'all' }))
}

// A problem report from Report a problem: the customer's observation, not a
// verified technical fault (those are only in the AI Bug Monitor).
export function isProblemReport(ticket) {
  return ticket?.category === 'technical' && ticket?.report?.source === 'customer_report'
}

export function isMoreScansRequest(ticket) {
  return ticket?.category === 'request_more_scans'
}

function count(value) {
  return Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : null
}

// Support: the open count and the lanes come from the server totals. Request
// more scans has no server filter, so it is counted among the loaded tickets
// only (first page of each lane) and says so.
export function supportOverview(supportData, { today } = {}) {
  if (!supportData) return null
  const loaded = ticketsWithLane(supportData)
  const loadedOpen = loaded.filter((ticket) => OPEN_STATUSES.includes(ticket.status))
  const waiting = supportData.waiting || {}
  const open = count(waiting.total)
  const technicalOpen = loadedOpen.filter((ticket) => ticket.lane === 'technical')
  return {
    free: count(waiting.free),
    technical: count(waiting.technical),
    technicalHigh: technicalOpen.filter((ticket) => ticket.priority === 'high').length,
    problemReports: technicalOpen.filter(isProblemReport).length,
    loadedOpen: loadedOpen.length,
    moreScans: loadedOpen.filter(isMoreScansRequest).length,
    moreScansMayBeIncomplete: open === null || open > loadedOpen.length,
    newToday: loaded.filter((ticket) => String(ticket.created_at || '').slice(0, 10) === today).length,
    open,
    paid: count(waiting.paid),
  }
}

const RESOURCE_TYPES = ['resource', 'timeout']
const STARTUP_TYPES = ['startup', 'chunkLoad']

export function bugOverview(summary) {
  if (!summary || !Array.isArray(summary.groups)) return null
  const groups = summary.groups
  const active = groups.filter((group) => group.status !== 'acknowledged')
  return {
    active: active.length,
    affected: count(summary.affectedCount),
    camera: groups.filter((group) => group.feature === 'camera'),
    groups,
    high: active.filter((group) => group.severity === 'high').length,
    highest: active.find((group) => group.severity === 'high') || null,
    limited: groups.length >= BUG_MONITOR_GROUP_LIMIT,
    newCount: count(summary.newCount),
    recurringCount: count(summary.recurringCount),
    resources: groups.filter((group) => RESOURCE_TYPES.includes(group.errorType)),
    startup: groups.filter((group) => STARTUP_TYPES.includes(group.errorType)),
  }
}

export function natureOverview(reports, { isNatureFeedback, reviewOutcomeOf } = {}) {
  if (!Array.isArray(reports)) return null
  const nature = reports.filter((report) => isNatureFeedback(report))
  const open = nature.filter((report) => OPEN_STATUSES.includes(report.status))
  return {
    limited: reports.length >= NATURE_REPORT_LIMIT,
    open: open.length,
    unreviewed: nature.filter((report) => reviewOutcomeOf(report) === 'unreviewed').length,
  }
}

// Security: only the event types that a server rule produces today. Each row
// counts what the latest events (at most 50) contain; a type without a
// verified source is listed separately as not available, never as zero.
export const SECURITY_BLOCKED_TYPES = [
  { type: 'API_RATE_LIMITED', label: 'Anropsgräns eller kvot (429)' },
  { type: 'PREMIUM_ACCESS_DENIED', label: 'Premiumåtkomst nekad' },
  { type: 'CROSS_USER_ACCESS_DENIED', label: 'Åtkomst till annat konto nekad' },
  { type: 'QUOTA_BYPASS_ATTEMPT', label: 'Kvotförsök' },
]

export const SECURITY_TYPES_WITHOUT_SOURCE = [
  { type: 'AI_USAGE_SPIKE', label: 'AI-användningsspikar' },
  { type: 'BILLING_TAMPER_ATTEMPT', label: 'Betalningsmanipulation' },
  { type: 'AUTH_FAILURE_BURST', label: 'Upprepade inloggningsfel' },
]

export const REGISTRATION_SIGNALS = [
  { id: 'disposable', label: 'Engångsmejlsspärr', state: 'prepared', note: 'Förberedd, inte aktiverad. Inget verifierat anrop från Supabase Auth ännu, så skyddet visas inte som aktivt.' },
  { id: 'domains', label: 'Kända blockerade domäner och regelträffar', state: 'unavailable', note: 'Inga regelträffar registreras ännu.' },
  { id: 'multi-account', label: 'Misstänkta multipla konton', state: 'unavailable', note: 'Ingen verifierad datakälla.' },
  { id: 'trial', label: 'Misstänkt trialmissbruk', state: 'unavailable', note: 'Ingen verifierad datakälla.' },
  { id: 'registrations', label: 'Registreringsmönster', state: 'unavailable', note: 'Ingen verifierad datakälla.' },
]

function eventCount(event) {
  const value = Number(event?.event_count ?? event?.count)
  return Number.isSafeInteger(value) && value > 0 ? value : 1
}

function eventTime(event) {
  return String(event?.last_seen_at || event?.occurred_at || event?.timestamp || '')
}

function summarizeType(events, type) {
  const matching = events.filter((event) => event?.type === type)
  return {
    count: matching.reduce((sum, event) => sum + eventCount(event), 0),
    events: matching.length,
    latest: matching.map(eventTime).filter(Boolean).sort().at(-1) || '',
  }
}

// The disposable-email hook counts as active only on evidence: a call that
// Supabase Auth itself made to the Postgres hook (only Auth may run it),
// recorded in the database. A configuration flag or an old record is not
// enough; after AUTH_HOOK_STALE_DAYS without a verified
// call the row says so instead of claiming the protection is running.
export const AUTH_HOOK_STALE_DAYS = 14

export function authHookStatus(authHook, now = Date.now()) {
  const verified = Date.parse(authHook?.lastVerifiedAt || '')
  if (!Number.isFinite(verified)) return { state: 'inactive', lastVerifiedAt: '' }
  const stale = now - verified > AUTH_HOOK_STALE_DAYS * 24 * 60 * 60 * 1000
  return { state: stale ? 'unconfirmed' : 'active', lastVerifiedAt: authHook.lastVerifiedAt }
}

// Rows for "Registreringsskydd & gratisperioder". Disposable blocks are their
// own count and never part of "Nekad åtkomst".
export function registrationSignals(value, now = Date.now()) {
  const hook = authHookStatus(value?.authHook, now)
  const disposable = value?.disposable || { count: 0, latest: '' }
  return REGISTRATION_SIGNALS.map((signal) => {
    if (signal.id === 'disposable') {
      if (hook.state === 'active') {
        return { ...signal, note: `Aktiv. Senaste verifierade anrop från Supabase Auth ${formatAdminTime(hook.lastVerifiedAt)}.`, pill: { text: 'Aktiv', tone: 'teal' } }
      }
      if (hook.state === 'unconfirmed') {
        return { ...signal, note: `Inget verifierat anrop på över ${AUTH_HOOK_STALE_DAYS} dagar (senast ${formatAdminTime(hook.lastVerifiedAt)}). Kontrollera att hooken är på.`, pill: { text: 'Ej bekräftad', tone: 'amber' } }
      }
      return { ...signal, pill: { text: 'Ej aktiv', tone: 'muted' } }
    }
    if (signal.id === 'domains' && hook.state !== 'inactive') {
      return {
        ...signal,
        note: disposable.count
          ? `${disposable.count} blockerade registreringsförsök med engångsmejl bland hämtade händelser${disposable.latest ? ` · senast ${formatAdminTime(disposable.latest)}` : ''}. Inga adresser sparas.`
          : 'Inga blockerade registreringsförsök bland hämtade händelser. Inga adresser sparas.',
        pill: disposable.count ? { text: 'Blockerad', tone: 'red' } : { text: '0 hämtade', tone: 'neutral' },
      }
    }
    return { ...signal, pill: signal.state === 'prepared' ? { text: 'Ej aktiv', tone: 'muted' } : { text: UNAVAILABLE_LABEL, tone: 'muted' } }
  })
}

export function securityOverview(events, authHook = null) {
  if (!Array.isArray(events)) return null
  const blocked = SECURITY_BLOCKED_TYPES.map((item) => ({ ...item, ...summarizeType(events, item.type) }))
  const withoutSource = SECURITY_TYPES_WITHOUT_SOURCE.map((item) => {
    const summary = summarizeType(events, item.type)
    return { ...item, ...summary, available: summary.events > 0 }
  })
  const rateLimited = blocked.find((item) => item.type === 'API_RATE_LIMITED').count
  const blockedTotal = blocked.reduce((sum, item) => sum + item.count, 0)
  const starts = events.map((event) => String(event?.occurred_at || event?.last_seen_at || '')).filter(Boolean).sort()
  const ends = events.map(eventTime).filter(Boolean).sort()
  return {
    authHook: authHook && typeof authHook.lastVerifiedAt === 'string' ? authHook : null,
    blocked,
    blockedTotal,
    disposable: summarizeType(events, 'DISPOSABLE_SIGNUP_BLOCKED'),
    // Rate-limit answers (HTTP 429) are normal protection, not proof of an
    // attack. Denied access and quota attempts are counted separately.
    deniedTotal: blockedTotal - rateLimited,
    from: starts[0] || '',
    limited: events.length >= SECURITY_EVENT_LIMIT,
    quotaAttempts: blocked.find((item) => item.type === 'QUOTA_BYPASS_ATTEMPT').count,
    rateLimited,
    rows: events.length,
    to: ends.at(-1) || '',
    withoutSource,
  }
}

// One line for the overview row: what the number is made of.
export function securitySubline(value) {
  if (!value) return ''
  if (!value.blockedTotal) return 'Inga avvisade anrop bland hämtade händelser'
  return `${value.rateLimited} anropsgräns eller kvot (429) · ${value.deniedTotal} nekad åtkomst`
}

export function formatAdminTime(value) {
  const date = new Date(value)
  if (!value || Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
