import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../services/supabaseClient.js'
import BugMonitorPanel from './BugMonitorPanel.jsx'
import SecurityCenterPanel from './SecurityCenterPanel.jsx'
import SupportPanel from '../../features/aiHelp/SupportPanel.jsx'
import { requestSupport } from '../../features/aiHelp/supportClient.js'
import { SupportReportDetails } from '../../features/aiHelp/ReportProblem.jsx'
import { reportProblemCopy } from '../../features/aiHelp/reportProblemCopy.js'
import TestFeedbackAdminPanel from '../../features/testFeedback/TestFeedbackAdminPanel.jsx'
import { listTestFeedback } from '../../features/testFeedback/testFeedbackClient.js'
import { isNatureFeedback, natureReviewOutcomeOf } from '../../features/testFeedback/testFeedbackOptions.js'
import AccountAccessAdmin from './AccountAccessAdmin.jsx'
import PlanCommercialAdmin from './PlanCommercialAdmin.jsx'
import SumUpCheckoutInspectAdmin from './SumUpCheckoutInspectAdmin.jsx'
import SalesSummaryAdmin from './SalesSummaryAdmin.jsx'
import PaymentMonitoringAdmin from './PaymentMonitoringAdmin.jsx'
import UserStatisticsAdmin from './UserStatisticsAdmin.jsx'
import {
  BUG_MONITOR_GROUP_LIMIT,
  NATURE_REPORT_LIMIT,
  SUPPORT_PAGE_SIZE,
  bugOverview,
  formatAdminTime,
  isMoreScansRequest,
  natureOverview,
  securityOverview,
  securitySubline,
  supportOverview,
  ticketsWithLane,
} from './admin/adminOverviewData.js'
import { AdminNavRow, AdminSectionName, AdminStat } from './admin/AdminParts.jsx'
import AdminSecurityAbuse from './admin/AdminSecurityAbuse.jsx'
import AdminSignalView from './admin/AdminSignalView.jsx'
import AdminAlerts from './admin/AdminAlerts.jsx'
import { bugGroupTitle } from './admin/bugGroupText.js'
import './AdminPanel.css'

// Admin panel V2 (Sprint 3, 29 Dec 2026): an overview in two columns,
// Customer administration and System monitoring, that opens the existing
// admin panels. The overview fetches its numbers once when it opens and on
// Refresh; open detail panels keep their own deliberate monitoring.

const CATEGORY_LABELS = { billing: 'Betalning och abonnemang', technical: 'Tekniskt fel', account: 'Mitt konto', other: 'Appen och funktioner', request_more_scans: 'Request more scans' }
const STATUS_LABELS = { open: 'Nytt', in_progress: 'Öppet', answered: 'Svarat', resolved: 'Klart' }
const QUEUE_FILTERS = [
  { id: 'all', label: 'Alla öppna' },
  { id: 'today', label: 'Nya i dag' },
  { id: 'technical', label: 'Teknisk kö' },
  { id: 'paid', label: 'Betalande kö' },
  { id: 'free', label: 'Gratis kö' },
  { id: 'more-scans', label: 'Request more scans' },
  { id: 'history', label: 'Tidigare ärenden' },
]
const PANEL_TITLES = {
  alerts: 'Automatiska larm',
  bugs: 'Tekniska fel',
  camera: 'Kamera & ljud',
  'nature-feedback': 'AI-träffsäkerhet – Naturfeedback',
  'payment-monitoring': 'Payment Monitoring',
  resources: 'Resursförbrukning',
  sales: 'Försäljningsstatistik',
  security: 'Security & Abuse Monitoring',
  startup: 'Start & uppdatering',
  statistics: 'User Statistics',
  subscriptions: 'Abonnemang & betalningar',
  support: 'Kundtjänst – alla köverktyg',
  users: 'Användare',
}

function ticketLabel(ticket) {
  if (ticket?.report?.problem) return `Problemrapport · ${reportProblemCopy('en').problems[ticket.report.problem] || ticket.report.problem}`
  return CATEGORY_LABELS[ticket.category] || ticket.category
}
function latestCustomerMessage(ticket) { return [...(ticket.thread || [])].reverse().find((item) => item.role === 'customer')?.message || 'Nytt supportärende' }

async function adminGet(token, path) {
  const response = await fetch(path, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.ok !== true) throw new Error('unavailable')
  return payload
}

const IDLE = { state: 'idle', value: null }
const FAILED_PILL = { text: 'Ej tillgängligt', tone: 'muted' }

export default function BugMonitorAdminEntry() {
  const [token, setToken] = useState('')
  const [activePanel, setActivePanel] = useState('overview')
  const panelRef = useRef(null)
  const shownPanel = useRef('overview')
  // When another admin view opens, bring the panel header into view so the
  // new content starts at the top instead of under the bottom menu.
  useEffect(() => {
    if (shownPanel.current === activePanel) return
    shownPanel.current = activePanel
    const node = panelRef.current
    if (!node || typeof node.scrollIntoView !== 'function') return
    if (node.getBoundingClientRect().top < 0 || node.getBoundingClientRect().top > window.innerHeight * 0.4) node.scrollIntoView({ block: 'start' })
  }, [activePanel])
  const [supportData, setSupportData] = useState(null)
  const [supportState, setSupportState] = useState('idle')
  const [historyData, setHistoryData] = useState(null)
  const [nature, setNature] = useState(IDLE)
  const [bugs, setBugs] = useState(IDLE)
  const [security, setSecurity] = useState(IDLE)
  const [loadedAt, setLoadedAt] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [queueFilter, setQueueFilter] = useState('all')
  const [focusedTicket, setFocusedTicket] = useState(null)
  const [reply, setReply] = useState('')
  const [replying, setReplying] = useState(false)
  const [replyNotice, setReplyNotice] = useState('')
  const [customerDetails, setCustomerDetails] = useState(null)
  const [customerLoading, setCustomerLoading] = useState(false)

  useEffect(() => { let cancelled = false; (async () => { if (!supabase) return; const { data } = await supabase.auth.getSession(); const accessToken = data?.session?.access_token || ''; if (!accessToken) return; const response = await fetch('/api/billing/capability', { headers: { Authorization: `Bearer ${accessToken}` } }); const payload = await response.json().catch(() => ({})); if (!cancelled && response.ok && payload?.billing_admin === true) setToken(accessToken) })().catch(() => {}); return () => { cancelled = true } }, [])

  const loadSupport = useCallback(async () => {
    if (!token) return
    const [result, history] = await Promise.all([requestSupport({ admin: true, query: { pagePaid: 1, pageFree: 1, pageTechnical: 1 } }), requestSupport({ admin: true, query: { history: 1, historyPage: 1 } })])
    if (result?.ok) { setSupportData(result); setSupportState('ready') } else setSupportState('failed')
    if (history?.ok) setHistoryData(history)
  }, [token])

  const loadOverview = useCallback(async () => {
    if (!token) return
    setRefreshing(true)
    setNature((current) => ({ ...current, state: 'loading' }))
    setBugs((current) => ({ ...current, state: 'loading' }))
    setSecurity((current) => ({ ...current, state: 'loading' }))
    const natureTask = listTestFeedback()
      .then((result) => setNature(result?.ok ? { state: 'ready', value: natureOverview(result.reports || [], { isNatureFeedback, reviewOutcomeOf: natureReviewOutcomeOf }) } : { state: 'failed', value: null }))
      .catch(() => setNature({ state: 'failed', value: null }))
    const bugsTask = adminGet(token, '/api/bug-monitor')
      .then((payload) => { const value = bugOverview(payload.summary); setBugs(value ? { state: 'ready', value } : { state: 'failed', value: null }) })
      .catch(() => setBugs({ state: 'failed', value: null }))
    const securityTask = adminGet(token, '/api/security-center')
      .then((payload) => { const value = securityOverview(payload.events, payload.authHook); setSecurity(value ? { state: 'ready', value } : { state: 'failed', value: null }) })
      .catch(() => setSecurity({ state: 'failed', value: null }))
    await Promise.all([loadSupport().catch(() => setSupportState('failed')), natureTask, bugsTask, securityTask])
    setLoadedAt(new Date().toISOString())
    setRefreshing(false)
  }, [loadSupport, token])

  // Fetch once when the overview first opens; afterwards only on Refresh.
  useEffect(() => {
    if (!token || activePanel !== 'overview' || loadedAt || refreshing) return undefined
    const timer = setTimeout(() => { void loadOverview() }, 0)
    return () => clearTimeout(timer)
  }, [activePanel, loadOverview, loadedAt, refreshing, token])

  const today = new Date().toISOString().slice(0, 10)
  const support = useMemo(() => supportOverview(supportData, { today }), [supportData, today])
  const openTickets = useMemo(() => ticketsWithLane(supportData).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), [supportData])
  const historyTickets = useMemo(() => (historyData?.tickets || []).map((ticket) => ({ ...ticket, lane: 'history' })).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))), [historyData])
  const recentTickets = useMemo(() => [...openTickets, ...historyTickets].filter((ticket, index, all) => all.findIndex((item) => item.id === ticket.id) === index).sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at))), [openTickets, historyTickets])
  const filteredTickets = queueFilter === 'history'
    ? historyTickets
    : openTickets.filter((ticket) => {
      if (queueFilter === 'all') return true
      if (queueFilter === 'today') return String(ticket.created_at || '').slice(0, 10) === today
      if (queueFilter === 'more-scans') return isMoreScansRequest(ticket) && ['open', 'in_progress'].includes(ticket.status)
      return ticket.lane === queueFilter
    })

  function openQueue(filter) { setQueueFilter(filter); setFocusedTicket(null); setCustomerDetails(null); setReply(''); setReplyNotice(''); setActivePanel('queue') }
  function openTicket(ticket) { setFocusedTicket(ticket); setCustomerDetails(null); setReply(''); setReplyNotice(''); setActivePanel('ticket') }
  async function showCustomerDetails() {
    if (!focusedTicket || customerLoading || customerDetails) return
    setCustomerLoading(true)
    const result = await requestSupport({ admin: true, query: { customer: 1, ticketId: focusedTicket.id } })
    if (result.ok) setCustomerDetails(result.customer)
    else setReplyNotice('Kontouppgifterna kunde inte hämtas.')
    setCustomerLoading(false)
  }
  async function sendReply(event) {
    event.preventDefault(); if (!focusedTicket || !reply.trim() || replying) return
    setReplying(true); setReplyNotice('')
    const result = await requestSupport({ admin: true, command: { action: 'reply', ticketId: focusedTicket.id, version: focusedTicket.version, message: reply.trim() } })
    if (result.ok) { setReply(''); setReplyNotice('Svaret skickades till kunden.'); await loadSupport() } else setReplyNotice('Svaret kunde inte skickas. Försök igen.')
    setReplying(false)
  }
  function back() { if (activePanel === 'ticket') { setActivePanel('queue'); setFocusedTicket(null) } else setActivePanel('overview') }

  if (!token) return null
  const supportStatState = supportState === 'failed' ? 'failed' : support ? 'ready' : 'loading'
  const natureValue = nature.value
  const bugValue = bugs.value
  const securityValue = security.value
  const bugPill = (items) => {
    if (bugs.state === 'failed') return FAILED_PILL
    if (!bugValue) return null
    const high = items.some((group) => group.severity === 'high' && group.status !== 'acknowledged')
    return { text: `${high ? '▲ ' : ''}${items.length} ${items.length === 1 ? 'grupp' : 'grupper'}`, tone: high ? 'red' : 'neutral' }
  }
  const title = activePanel === 'overview' ? 'Adminpanel' : activePanel === 'queue' ? 'Kundtjänst' : activePanel === 'ticket' ? 'Svara kunden' : PANEL_TITLES[activePanel]

  return <section ref={panelRef} className={`admin-panel admin-v2${activePanel === 'overview' ? ' admin-v2--overview' : ''}`} aria-label="Adminpanel">
    <header className="admin-v2__top">
      {activePanel !== 'overview' ? <button type="button" className="admin-panel__back" onClick={back} aria-label="Tillbaka">‹</button> : null}
      <div className="admin-v2__intro">
        <h2>{title}</h2>
        {activePanel === 'overview' ? <p>Kundärenden och systemstatus på ett ställe.</p> : null}
      </div>
      <div className="admin-v2__account">
        {activePanel === 'overview' ? <>
          <span className="admin-v2__updated" aria-live="polite">{refreshing ? 'Hämtar…' : loadedAt ? `Hämtad ${formatAdminTime(loadedAt)}` : ''}</span>
          <button type="button" className="admin-v2__refresh" onClick={() => void loadOverview()} disabled={refreshing}><span aria-hidden="true">↻ </span>Uppdatera</button>
        </> : null}
        <span className="admin-panel__identity" role="group" aria-label="Administratör Hassan"><span className="admin-panel__shield" aria-hidden="true">✓</span><span><strong>Hassan</strong><small>Administratör</small></span></span>
      </div>
    </header>

    {activePanel === 'overview' ? <div className="admin-v2__columns">
      <section className="admin-v2__area admin-v2__area--customer" aria-labelledby="admin-v2-customer">
        <div className="admin-v2__heading"><span className="admin-v2__symbol" aria-hidden="true">◉</span><div><h3 id="admin-v2-customer">Kundadministration</h3><p>Kundtjänst, användare och affärer</p></div></div>
        <div className="admin-v2__stats" role="group" aria-label="Kundtjänstens räknare">
          <AdminStat label="Öppna ärenden" state={supportStatState} value={support?.open} onClick={() => openQueue('all')} />
          <AdminStat label="Fler skanningar" note="bland inlästa" state={supportStatState} value={support?.moreScans} onClick={() => openQueue('more-scans')} />
          <AdminStat label="Nya i dag" note="bland inlästa" state={supportStatState} value={support?.newToday} onClick={() => openQueue('today')} />
          <AdminStat label="Tekniska ärenden" note="kundrapporter, inte verifierade fel" alert={Boolean(support?.technicalHigh)} state={supportStatState} value={support?.technical} onClick={() => openQueue('technical')} />
        </div>
        <AdminSectionName title="Kundtjänst" note="Ärendehantering" />
        <nav className="admin-v2__navlist" aria-label="Kundtjänst">
          <AdminNavRow icon="✉" title="Kundtjänst" sub="Nya, väntande, besvarade och tidigare ärenden" pill={supportStatState === 'failed' ? FAILED_PILL : support?.open !== null && support ? { text: `${support.open} öppna`, tone: 'neutral' } : null} onClick={() => openQueue('all')} />
          <AdminNavRow icon="⚑" title="Problemrapporter" sub="Report a problem · teknisk kö efter allvarlighetsgrad, oavsett betalstatus" pill={supportStatState === 'failed' ? FAILED_PILL : support ? { text: support.technicalHigh ? `▲ ${support.technicalHigh} hög prioritet` : `${support.technical ?? 0} öppna`, tone: support.technicalHigh ? 'red' : 'neutral' } : null} onClick={() => openQueue('technical')} />
          <AdminNavRow icon="+" title="Request more scans" sub="Begäran om fler skanningar · eget filter" pill={supportStatState === 'failed' ? FAILED_PILL : support ? { text: `${support.moreScans} i inlästa`, tone: support.moreScans ? 'amber' : 'neutral' } : null} onClick={() => openQueue('more-scans')} />
        </nav>
        <AdminSectionName title="Konton & affärer" />
        <nav className="admin-v2__navlist" aria-label="Konton och affärer">
          <AdminNavRow icon="◎" title="Användare" sub="Konton, behörigheter och status" onClick={() => setActivePanel('users')} />
          <AdminNavRow icon="▤" title="User Statistics" sub="Registreringar, trial, kunder och skanningar" onClick={() => setActivePanel('statistics')} />
          <AdminNavRow icon="▣" title="Abonnemang & betalningar" sub="Planer, köp och förnyelser" onClick={() => setActivePanel('subscriptions')} />
          <AdminNavRow icon="▥" title="Försäljningsstatistik" sub="Summeringar och transaktioner" onClick={() => setActivePanel('sales')} />
        </nav>
        <p className="admin-v2__note">{`Fler skanningar och Nya i dag räknas bland de inlästa öppna ärendena (${support?.loadedOpen ?? 0} st, högst ${SUPPORT_PAGE_SIZE} per kö). Öppna ärenden är kundtjänstens totala antal, inklusive tekniska ärenden. Problemrapporter är kundens egna observationer och räknas inte som tekniska fel i AI Bug Monitor.`}</p>
        <TicketList title="Senaste supportärenden" tickets={recentTickets.slice(0, 3)} onReply={openTicket} />
      </section>

      <section className="admin-v2__area admin-v2__area--system" aria-labelledby="admin-v2-system">
        <div className="admin-v2__heading"><span className="admin-v2__symbol" aria-hidden="true">⌁</span><div><h3 id="admin-v2-system">Systemövervakning</h3><p>Teknik, resurser och kvalitet</p></div></div>
        <div className="admin-v2__stats" role="group" aria-label="Systemövervakningens räknare">
          <AdminStat label="Hög prioritet" alert={Boolean(bugValue?.high)} state={bugs.state} value={bugValue?.high} onClick={() => setActivePanel('bugs')} />
          <AdminStat label="Tekniska fel" note={bugValue?.limited ? `senaste ${BUG_MONITOR_GROUP_LIMIT} grupperna` : 'aktiva grupper'} state={bugs.state} value={bugValue?.active} onClick={() => setActivePanel('bugs')} />
          <AdminStat label="AI-feedback" note={natureValue?.limited ? `senaste ${NATURE_REPORT_LIMIT} rapporterna` : 'öppna rapporter'} state={nature.state} value={natureValue?.open} onClick={() => setActivePanel('nature-feedback')} />
        </div>
        {bugValue?.highest ? <div className="admin-v2__notice" role="status"><span className="admin-v2__notice-icon" aria-hidden="true">▲</span><div><b>{`Allvarligt fel · ${bugGroupTitle(bugValue.highest)}`}</b><small>{`${bugValue.highest.count} händelser · ${bugValue.highest.affectedCount} drabbade`}</small></div><span className="admin-v2__pill admin-v2__pill--red">Hög</span></div> : null}
        <AdminSectionName title="Teknisk status" note="Fel och drabbade" />
        <nav className="admin-v2__navlist" aria-label="Teknisk status">
          <AdminNavRow icon="!" title="Tekniska fel" sub="AI Bug Monitor · grupperade fel" pill={bugPill(bugValue?.groups || [])} onClick={() => setActivePanel('bugs')} />
          <AdminNavRow icon="⌁" title="Resursförbrukning" sub="Rapporterade resurs- och tidsgränsfel" pill={bugPill(bugValue?.resources || [])} onClick={() => setActivePanel('resources')} />
          <AdminNavRow icon="◉" title="Kamera & ljud" sub="Kamerans felrapporter och diagnostik" pill={bugPill(bugValue?.camera || [])} onClick={() => setActivePanel('camera')} />
          <AdminNavRow icon="↻" title="Start & uppdatering" sub="Misslyckad start och laddning efter versionsbyte" pill={bugPill(bugValue?.startup || [])} onClick={() => setActivePanel('startup')} />
        </nav>
        <AdminSectionName title="Kvalitet, säkerhet & larm" />
        <nav className="admin-v2__navlist" aria-label="Kvalitet, säkerhet och larm">
          <AdminNavRow icon="◎" title="AI-träffsäkerhet" sub="Naturfeedback och möjliga kvalitetsfel" pill={nature.state === 'failed' ? FAILED_PILL : natureValue ? { text: `${natureValue.open} öppna`, tone: natureValue.open ? 'amber' : 'neutral' } : null} onClick={() => setActivePanel('nature-feedback')} />
          <AdminNavRow icon="▣" title="Payment Monitoring" sub="Köp, återkommande betalningar och larm" onClick={() => setActivePanel('payment-monitoring')} />
          <AdminNavRow icon="◇" title="Security & Abuse Monitoring" sub={securityValue ? securitySubline(securityValue) : 'Avvisade anrop och saknade signaler'} pill={security.state === 'failed' ? FAILED_PILL : securityValue ? { text: `${securityValue.blockedTotal} avvisade`, tone: securityValue.deniedTotal ? 'amber' : 'neutral' } : null} onClick={() => setActivePanel('security')} />
          <AdminNavRow icon="!" title="Automatiska larm" sub="Hög prioritet · grupperade mejl" pill={{ text: '2 mottagare', tone: 'teal' }} onClick={() => setActivePanel('alerts')} />
        </nav>
        <p className="admin-v2__note">Resurssignaler är inte temperaturmätningar och fångar inte alla krascher. AI-feedback måste granskas manuellt.</p>
      </section>
    </div> : null}

    {activePanel === 'queue' ? <section className="admin-v2__queue" aria-label="Kundtjänstens köer">
      <div className="admin-v2__filters" role="group" aria-label="Filter för ärenden">
        {QUEUE_FILTERS.map((filter) => <button key={filter.id} type="button" className="admin-v2__filter" aria-pressed={queueFilter === filter.id} onClick={() => openQueue(filter.id)}>{filter.label}</button>)}
        <button type="button" className="admin-v2__filter admin-v2__filter--tools" onClick={() => setActivePanel('support')}>Alla köverktyg ›</button>
      </div>
      {queueFilter === 'more-scans' || queueFilter === 'today' ? <p className="admin-v2__note" role="note">{`Visar ärenden bland de ${support?.loadedOpen ?? 0} inlästa öppna ärendena (högst ${SUPPORT_PAGE_SIZE} per kö).${support?.moreScansMayBeIncomplete ? ' Fler kan finnas i kundtjänstens kö.' : ''}${queueFilter === 'more-scans' ? ' Inga skanningar tilldelas automatiskt.' : ''}`}</p> : null}
      <TicketList title={QUEUE_FILTERS.find((filter) => filter.id === queueFilter)?.label || 'Supportärenden'} tickets={filteredTickets} onReply={openTicket} />
    </section> : null}

    {activePanel === 'ticket' && focusedTicket ? <section className="admin-panel__ticket-detail" aria-label="Svara på supportärende">
      <p className="eyebrow">{CATEGORY_LABELS[focusedTicket.category] || focusedTicket.category}</p>
      <h3>Svara kunden</h3>
      <div className="admin-panel__customer">
        <span><strong>{focusedTicket.customer?.name || 'Kund'}</strong><small>{customerDetails?.email || focusedTicket.customer?.maskedEmail || 'Ingen mejladress tillgänglig'}</small></span>
        {!customerDetails ? <button type="button" onClick={showCustomerDetails} disabled={customerLoading}>{customerLoading ? 'Hämtar…' : 'Visa kontouppgifter'}</button> : null}
      </div>
      {focusedTicket.report || focusedTicket.attachment ? <SupportReportDetails report={focusedTicket.report} attachment={focusedTicket.attachment} /> : null}
      <div className="admin-panel__conversation">{(focusedTicket.thread || []).map((item, index) => <p key={index}><strong>{item.role === 'customer' ? 'Kund' : 'Support'}:</strong> {item.message}</p>)}</div>
      <form onSubmit={sendReply}><label htmlFor="admin-direct-reply">Meddelande</label><textarea id="admin-direct-reply" value={reply} maxLength={2000} onChange={(event) => setReply(event.target.value)} placeholder="Skriv ditt svar till kunden" autoFocus /><button type="submit" className="admin-panel__reply admin-panel__reply--large" disabled={replying || !reply.trim()}>{replying ? 'Skickar…' : 'Skicka svar'}</button></form>
      {replyNotice ? <p role="status">{replyNotice}</p> : null}
    </section> : null}

    <div className="admin-panel__content admin-v2__detail">
      {activePanel === 'support' ? <SupportPanel admin /> : null}
      {activePanel === 'users' ? <AccountAccessAdmin token={token} /> : null}
      {activePanel === 'statistics' ? <UserStatisticsAdmin token={token} /> : null}
      {activePanel === 'subscriptions' ? <><PlanCommercialAdmin /><SumUpCheckoutInspectAdmin /></> : null}
      {activePanel === 'sales' ? <SalesSummaryAdmin token={token} /> : null}
      {activePanel === 'payment-monitoring' ? <PaymentMonitoringAdmin token={token} /> : null}
      {activePanel === 'bugs' ? <><BugMonitorPanel token={token} /><TestFeedbackAdminPanel excludeNature /></> : null}
      {activePanel === 'resources' || activePanel === 'camera' || activePanel === 'startup' ? <AdminSignalView kind={activePanel} bugs={bugs} /> : null}
      {activePanel === 'nature-feedback' ? <TestFeedbackAdminPanel natureOnly /> : null}
      {activePanel === 'security' ? <><AdminSecurityAbuse security={security} /><SecurityCenterPanel token={token} /></> : null}
      {activePanel === 'alerts' ? <AdminAlerts /> : null}
    </div>
  </section>
}

function TicketList({ title, tickets, onReply }) {
  return <section className="admin-panel__recent" aria-label={title}><h3>{title}</h3>{tickets.length === 0 ? <p>Inga ärenden i denna kö.</p> : tickets.map((ticket) => <article className="admin-panel__ticket" key={ticket.id}><span className="admin-panel__avatar" aria-hidden="true">{CATEGORY_LABELS[ticket.category]?.slice(0, 1) || 'K'}</span><span className="admin-panel__ticket-copy"><strong>{ticket.customer?.name || 'Kund'} · {ticketLabel(ticket)}{ticket.lane === 'technical' && ticket.priority === 'high' ? ' · ▲ Hög prioritet' : ''}</strong><small>{ticket.customer?.maskedEmail ? ticket.customer.maskedEmail + ' · ' : ''}{latestCustomerMessage(ticket)}</small></span><span className={`admin-panel__badge admin-panel__badge--${ticket.status}`}>{STATUS_LABELS[ticket.status] || ticket.status}</span><button type="button" className="admin-panel__reply" onClick={() => onReply(ticket)}>Svara</button></article>)}</section>
}
