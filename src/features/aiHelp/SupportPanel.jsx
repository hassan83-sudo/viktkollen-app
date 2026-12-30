import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { normalizeLanguageCode, getLanguageDefinition } from '../../i18n/languages.js'
import { SUPPORT_MESSAGE_MAX_CHARS } from '../../../api/_shared/aiHelp/supportLimits.js'
import { requestSupport } from './supportClient.js'
import {
  compareCustomerTickets,
  customerTicketStatus,
  markSupportRead,
  publishSupportTickets,
  unreadSupportReplies,
} from './supportUnread.js'
import { refreshCustomerSupportTickets, subscribeCustomerSupportTickets } from './supportTicketPoller.js'
import { formatSupportTicketWhen } from './supportPresentation.js'
import { supportChrome } from './supportChrome.js'
import SupportMessageComposer from './SupportMessageComposer.jsx'
import ConfirmDialog from '../../components/a11y/ConfirmDialog.jsx'
import ReportProblem, { SupportScreenshot } from './ReportProblem.jsx'
import { reportProblemCopy } from './reportProblemCopy.js'
import './SupportCustomer.css'

function ticketPublicNumber(ticket) {
  const value = Number(ticket?.ticket_number)
  return Number.isInteger(value) && value > 0 ? value : null
}

function ticketTitle(ticket, chrome, language) {
  if (ticket?.report?.problem) {
    const copy = reportProblemCopy(language)
    return `${copy.ticketTitle} · ${copy.problems[ticket.report.problem] || copy.problems.other}`
  }
  return ticket?.category === 'request_more_scans' ? chrome.request_more_scans : chrome.generalSupport
}

// Report details for the admin view. A report is the customer's observation,
// not a verified technical fault.
function ReportDetails({ report, attachment }) {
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

function ticketList(value) {
  if (Array.isArray(value)) return value
  if (Array.isArray(value?.tickets)) return value.tickets
  return []
}

function mergeCustomerTickets(previous, incoming) {
  const next = ticketList(incoming)
  const seen = new Set(next.map((ticket) => ticket.id))
  const extras = ticketList(previous).filter((ticket) => ticket?.id && !seen.has(ticket.id))
  return [...next, ...extras]
}

function HeadsetIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 14v-3a9 9 0 0 1 18 0v3M3 13h2a2 2 0 0 1 2 2v3H5a2 2 0 0 1-2-2v-3Zm18 0h-2a2 2 0 0 0-2 2v3h2a2 2 0 0 0 2-2v-3ZM17 18c0 3-3 3-5 3" />
    </svg>
  )
}

function SupportHoursCard() {
  return (
    <aside className="support-hours">
      <div className="support-hours-head">
        <div>
          <strong>We're here to help</strong>
          <span className="support-hours-small">Available every day</span>
        </div>
      </div>
      <div className="support-hours-row">
        <span className="support-hours-label">
          <svg className="support-hours-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          Support hours
        </span>
        <strong>09:00 – 22:00</strong>
      </div>
      <div className="support-hours-row">
        <span className="support-hours-label">
          <svg className="support-hours-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a8.5 8.5 0 1 1 16.1-4Z" />
          </svg>
          Target reply time
        </span>
        <strong>30 min</strong>
      </div>
      <p className="support-hours-small">Replies may sometimes take up to 24 hours.</p>
    </aside>
  )
}

function Ticket({ ticket, admin, chrome, onCommand, busy, eligible }) {
  const [reply, setReply] = useState('')
  const [priority, setPriority] = useState(ticket.priority)
  const [status, setStatus] = useState(ticket.status)
  return <article className="app-information" aria-label={`${chrome.title} ${ticket.id}`}>
    <h4>{chrome[ticket.category]} · {chrome[ticket.status]} · {chrome[ticket.priority]}</h4>
    <small>{Number.isInteger(ticket.queueNumber) ? `Kö ${ticket.queueNumber} · ` : ''}{ticketPublicNumber(ticket) ? `#${ticketPublicNumber(ticket)} · ` : ''}{ticket.id} · {ticket.created_at}</small>
    {ticket.due ? <p>Gratiskön har nästa tur efter tre betalande ärenden.</p> : null}
    {admin ? <ReportDetails report={ticket.report} attachment={ticket.attachment} /> : null}
    {ticket.thread.map((item, index) => <p key={index}><strong>{chrome[item.role]}:</strong> {item.message}</p>)}
    {admin && <form onSubmit={(event) => { event.preventDefault(); onCommand({ action: 'update', ticketId: ticket.id, version: ticket.version, priority, status }) }}>
      <label>{chrome.priority}<select value={priority} onChange={(e) => setPriority(e.target.value)}>{['high','normal','low'].map((value) => <option key={value} value={value}>{chrome[value]}</option>)}</select></label>
      <label>{chrome.status}<select value={status} onChange={(e) => setStatus(e.target.value)}>{['open','in_progress','answered','resolved'].map((value) => <option key={value} value={value}>{chrome[value]}</option>)}</select></label>
      <button className="secondary-button" disabled={busy}>{chrome.save}</button>
    </form>}
    {(admin || eligible) && <form onSubmit={async (event) => { event.preventDefault(); if (await onCommand({ action: 'reply', ticketId: ticket.id, version: ticket.version, message: reply })) setReply('') }}>
      <label>{chrome.message}<textarea value={reply} maxLength={SUPPORT_MESSAGE_MAX_CHARS} onChange={(e) => setReply(e.target.value)} placeholder={chrome.placeholder} /></label>
      <button className="secondary-button" disabled={busy || !reply.trim()}>{chrome.reply}</button>
    </form>}
  </article>
}

function CustomerTicket({ ticket, userId, chrome, language, onCommand, busy, eligible }) {
  const [open, setOpen] = useState(false)
  const [reply, setReply] = useState('')
  const unread = unreadSupportReplies(userId, ticket)
  const status = customerTicketStatus(ticket)
  const number = ticketPublicNumber(ticket)
  useEffect(() => {
    if (open && userId) markSupportRead(userId, ticket)
  }, [open, userId, ticket])
  const waiting = status === 'waitingReply'
  return (
    <details className="support-ticket-card" data-ticket-id={ticket.id} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="support-ticket-number">{number ? `#${number}` : '#'}</span>
        <span className="support-ticket-copy">
          <strong>{ticketTitle(ticket, chrome, language)}</strong>
          <time dateTime={ticket.created_at || undefined}>{formatSupportTicketWhen(ticket.updated_at || ticket.created_at, language)}</time>
        </span>
        {unread > 0 ? <span className="support-badge support-badge-green">{unread}</span> : null}
        <svg className="support-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      {open ? (
      <div className="support-thread">
        {(ticket.thread || []).map((item, index) => {
          const fromYou = item.role === 'customer'
          return (
            <div key={index} className={fromYou ? 'support-bubble-wrap support-bubble-wrap-you' : 'support-bubble-wrap'}>
              <span className="support-bubble-label">{fromYou ? chrome.you : chrome.agent}</span>
              <p className="support-bubble">{item.message}</p>
            </div>
          )
        })}
        {ticket.attachment ? <SupportScreenshot attachment={ticket.attachment} language={language} /> : null}
        {waiting ? <div className="support-waiting-note">{chrome.waitingForReply}</div> : null}
        {eligible ? (
          <SupportMessageComposer
            id={`support-reply-${ticket.id}`}
            value={reply}
            onChange={setReply}
            chrome={chrome}
            language={language}
            busy={busy}
            compact
            onSubmit={async (text) => {
              if (await onCommand({ action: 'reply', ticketId: ticket.id, version: ticket.version, message: text })) setReply('')
            }}
          />
        ) : null}
      </div>
      ) : null}
    </details>
  )
}

function QueueSection({ title, queue, emptyLabel, previousLabel, nextLabel, onPage, admin, chrome, busy, eligible, onCommand }) {
  const page = queue?.page || 1
  const pageCount = queue?.pageCount || 1
  const tickets = queue?.tickets || []
  return <div className="app-information" aria-label={title}>
    <h4>{title}</h4>
    <p>Väntande: {queue?.waiting ?? 0}. Sida {page} av {pageCount}.</p>
    {tickets.length === 0 && <p>{emptyLabel}</p>}
    {tickets.map((ticket) => <Ticket key={`${ticket.id}:${ticket.version}`} ticket={ticket} admin={admin} chrome={chrome} busy={busy} eligible={eligible || ticket.category === 'billing' || ticket.category === 'request_more_scans'} onCommand={onCommand} />)}
    <button type="button" className="secondary-button" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>{previousLabel}</button>
    <button type="button" className="secondary-button" disabled={busy || page >= pageCount} onClick={() => onPage(page + 1)}>{nextLabel}</button>
  </div>
}

export default function SupportPanel({ admin = false, userId = null, initiallyOpened = false }) {
  const { i18n } = useTranslation()
  const language = normalizeLanguageCode(i18n.resolvedLanguage || i18n.language)
  const chrome = supportChrome(language)
  const [opened, setOpened] = useState(admin || initiallyOpened)
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  // Customer view: a short green confirmation after a message was really sent.
  const [sentAt, setSentAt] = useState(0)
  useEffect(() => {
    if (!sentAt) return undefined
    const hide = setTimeout(() => setSentAt(0), 5000)
    return () => clearTimeout(hide)
  }, [sentAt])
  const [loadFailed, setLoadFailed] = useState(false)
  const [message, setMessage] = useState('')
  const [customerTab, setCustomerTab] = useState('waiting')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [loadedPage, setLoadedPage] = useState(1)
  const [delayHours, setDelayHours] = useState(10)
  const [selectedTickets, setSelectedTickets] = useState([])
  const [bulkAudience, setBulkAudience] = useState('waiting')
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [pagePaid, setPagePaid] = useState(1)
  const [pageFree, setPageFree] = useState(1)
  const [pageTechnical, setPageTechnical] = useState(1)
  const requestId = useRef(null)
  const seen = useRef(new Set())
  const active = useRef(true)
  const inFlight = useRef(false)
  const loadSequence = useRef(0)
  const chromeRef = useRef(chrome)
  useEffect(() => { chromeRef.current = chrome }, [chrome])
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  useEffect(() => {
    const openSupport = () => setOpened(true)
    window.addEventListener('viktkollen:open-human-support', openSupport)
    return () => window.removeEventListener('viktkollen:open-human-support', openSupport)
  }, [])
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current
    inFlight.current = true
    setLoading(true)
    try {
      const result = await requestSupport({ admin, query: admin ? { pagePaid, pageFree, pageTechnical } : null })
      if (!active.current || sequence !== loadSequence.current) return
      if (!result.ok) { setData(null); setLoadFailed(true); return }
      if (admin) for (const ticket of result.tickets || []) {
        const key = `${ticket.id}:${ticket.version}`
        if (ticket.notification_pending && !seen.current.has(key)) {
          try {
            if (typeof window !== 'undefined' && window.Notification?.permission === 'granted') {
              new window.Notification(chromeRef.current.pending, {
                body: chromeRef.current.adminTitle,
                tag: `viktkollen-support-${ticket.id}`,
              })
              seen.current.add(key)
            }
          } catch { /* Keep the pending count visible when notifications are unavailable. */ }
        }
      }
      setData((previous) => admin ? result : { ...result, tickets: mergeCustomerTickets(previous?.tickets, result) })
      if (admin && result.queues) {
        setPagePaid(result.queues.paid.page)
        setPageFree(result.queues.free.page)
        if (result.queues.technical) setPageTechnical(result.queues.technical.page)
      }
      if (!admin) {
        setLoadedPage(1)
        publishSupportTickets(result.tickets || [])
      }
      setLoadFailed(false)
    } finally {
      if (sequence === loadSequence.current) { inFlight.current = false; if (active.current) setLoading(false) }
    }
  }, [admin, pagePaid, pageFree, pageTechnical])
  useEffect(() => {
    if (!opened || !admin) return undefined
    const poll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void load()
    }
    const initial = setTimeout(poll, 0)
    const timer = setInterval(poll, 30000)
    const onVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      loadSequence.current += 1
    }
  }, [opened, load, admin])
  useEffect(() => {
    if (!opened || admin) return undefined
    return subscribeCustomerSupportTickets(userId, (payload) => {
      if (!active.current) return
      if (!payload?.ok) {
        setData(null)
        setLoadFailed(true)
        setLoading(false)
        return
      }
      setData((previous) => ({ ...payload, tickets: mergeCustomerTickets(previous?.tickets, payload) }))
      setLoadedPage(1)
      publishSupportTickets(payload.tickets || [])
      setLoadFailed(false)
      setLoading(false)
    })
  }, [opened, admin, userId])
  useEffect(() => {
    if (!opened || admin || !loadFailed) return undefined
    const retry = setTimeout(() => { void refreshCustomerSupportTickets() }, 3000)
    return () => clearTimeout(retry)
  }, [opened, admin, loadFailed])

  async function command(body) {
    if (busy || inFlight.current) return false
    setBusy(true); setNotice('')
    try {
      const result = await requestSupport({ admin, command: body })
      if (!active.current) return false
      if (!result.ok) {
        setNotice(result.code === 'CONFLICT' ? chrome.conflict : result.code === 'RATE_LIMITED' ? chrome.limited : result.code === 'PAID_SUPPORT_REQUIRED' ? chrome.policy : chrome.error)
        await load()
        return false
      }
      if (admin) setNotice(chrome.saved)
      else if (body.action === 'create' || body.action === 'reply') setSentAt(Date.now())
      await load()
      return true
    } finally { if (active.current) setBusy(false) }
  }

  const queueView = admin && data?.queues?.paid && data?.queues?.free
  const visibleTickets = queueView
    ? [...(data.queues.technical?.tickets || []), ...(data.queues.paid.tickets || []), ...(data.queues.free.tickets || [])]
    : (data?.tickets || [])
  const customerTickets = [...(data?.tickets || [])].sort((a, b) => compareCustomerTickets(userId, a, b))

  function requestBulkDelay() {
    if (busy) return
    const ticketIds = bulkAudience === 'selected' ? selectedTickets : null
    if (bulkAudience === 'selected' && !ticketIds.length) { setNotice('Välj minst ett ärende.'); return }
    setBulkConfirm(true)
  }

  async function sendBulkDelay() {
    setBulkConfirm(false)
    if (busy) return
    const ticketIds = bulkAudience === 'selected' ? selectedTickets : null
    if (bulkAudience === 'selected' && !ticketIds.length) { setNotice('Välj minst ett ärende.'); return }
    setBusy(true)
    try {
      const result = await requestSupport({ admin: true, command: { action: 'bulk_delay', hours: delayHours, ticketIds } })
      setNotice(result.ok ? `Meddelandet skickades till ${result.sentCount} ärenden.` : 'Utskicket misslyckades. Inga bekräftade utskick.')
      if (result.ok) { setSelectedTickets([]); await load() }
    } finally { setBusy(false) }
  }

  async function sendCustomerMessage(text, extra = {}) {
    requestId.current ||= crypto.randomUUID()
    const sent = await command({
      action: extra.ticketId ? 'reply' : 'create',
      requestId: extra.ticketId ? undefined : requestId.current,
      category: extra.ticketId ? undefined : 'other',
      message: text,
      ...extra,
    })
    if (sent) {
      requestId.current = extra.ticketId ? requestId.current : null
      setCustomerTab('waiting')
    }
    return sent
  }

  async function loadOlderCustomerTickets() {
    if (busy || loading) return
    const nextPage = loadedPage + 1
    const result = await requestSupport({ query: { page: nextPage } })
    if (!result?.ok) { setLoadFailed(true); return }
    setData((previous) => {
      const tickets = mergeCustomerTickets(result.tickets, previous?.tickets || [])
      publishSupportTickets(tickets)
      return { ...previous, ...result, tickets }
    })
    setLoadedPage(nextPage)
  }

  const waitingTickets = customerTickets.filter((ticket) => customerTicketStatus(ticket) === 'waitingReply')
  const repliedTickets = customerTickets.filter((ticket) => customerTicketStatus(ticket) !== 'waitingReply')
  const waitingCount = waitingTickets.length
  // Each tab shows how many requests it holds, also 0; reading a reply does not change it.
  const repliedCount = repliedTickets.length
  const unreadTotal = customerTickets.reduce((sum, ticket) => sum + unreadSupportReplies(userId, ticket), 0)
  const visibleCustomerTickets = customerTab === 'waiting' ? waitingTickets : repliedTickets
  // Every registered customer can contact customer support, whatever their plan.
  const showComposer = Boolean(data)

  return <section className={admin ? 'app-information support-panel' : 'support-shell'} aria-label={admin ? chrome.adminTitle : chrome.customerTitle} dir={getLanguageDefinition(language).direction} lang={language}>
    {admin ? <h3>{chrome.adminTitle}</h3> : null}
    {!opened && !admin && <>
      <header className="support-heading">
        <HeadsetIcon className="support-heading-icon" />
        <h2>{chrome.customerTitle}</h2>
      </header>
      <SupportHoursCard />
      <p>{chrome.policy}</p>
      <button type="button" className="secondary-button" onClick={() => setOpened(true)}>{chrome.check}</button>
    </>}
    {!opened && admin && <button type="button" className="secondary-button" onClick={() => setOpened(true)}>{chrome.check}</button>}
    {opened && admin && <>
      <p>{chrome.policy}</p>
      <p>{chrome.notice}</p>
      <button type="button" className="secondary-button" onClick={() => { void load() }} disabled={busy}>{chrome.refresh}</button>
      <div className="app-information" aria-label="Massmeddelande om svarstid">
        <h4>Massmeddelande om längre svarstid</h4>
        <label>Beräknad svarstid: {delayHours} {delayHours === 1 ? 'timme' : 'timmar'}
          <input type="range" min="1" max="24" step="1" value={delayHours} onChange={event => setDelayHours(Number(event.target.value))} />
        </label>
        <label>Mottagare <select value={bulkAudience} onChange={event => setBulkAudience(event.target.value)}><option value="waiting">Alla väntande ärenden</option><option value="selected">Markerade ärenden</option></select></label>
        {bulkAudience === 'selected' && visibleTickets.filter(ticket => ['open','in_progress'].includes(ticket.status)).map(ticket => <label key={ticket.id}><input type="checkbox" checked={selectedTickets.includes(ticket.id)} onChange={event => setSelectedTickets(current => event.target.checked ? [...current,ticket.id] : current.filter(id => id !== ticket.id))} /> {Number.isInteger(ticket.queueNumber) ? `Kö ${ticket.queueNumber} · ` : ''}{ticket.category} · {ticket.id}</label>)}
        <p>Vi har för närvarande många supportärenden. Det kan därför dröja upp till {delayHours} {delayHours === 1 ? 'timme' : 'timmar'} innan du får svar. Tack för ditt tålamod!</p>
        <button type="button" className="secondary-button" disabled={busy || !data || (bulkAudience === 'selected' && !selectedTickets.length)} onClick={requestBulkDelay}>Skicka till valda kunder</button>
      </div>
      {bulkConfirm && (
        <ConfirmDialog
          confirmLabel="Skicka"
          description="Skicka fördröjningsmeddelandet till valda kunder?"
          destructive={false}
          title="Massmeddelande om svarstid"
          onCancel={() => setBulkConfirm(false)}
          onConfirm={() => { void sendBulkDelay() }}
        />
      )}
      <p role="status">{chrome.pending}: {data?.pendingCount ?? '—'}</p>
      <button className="secondary-button" type="button" onClick={async () => {
        try {
          const permission = await window.Notification?.requestPermission()
          setNotice(permission === 'granted' ? chrome.notificationsEnabled : chrome.notificationsDenied)
        } catch { setNotice(chrome.notificationsDenied) }
      }}>{chrome.enableNotifications}</button>
      {(loadFailed || notice) && <p role="status">{loadFailed ? chrome.error : notice}</p>}
      {queueView ? <>
        <p>Väntande totalt: {data.waiting?.total ?? 0}. Tekniska: {data.waiting?.technical ?? 0}. Betalande: {data.waiting?.paid ?? 0}. Gratis: {data.waiting?.free ?? 0}.</p>
        {data.next?.queueNumber ? <>
          <p>Nästa ärende är könummer {data.next.queueNumber} i {data.next.lane === 'technical' ? 'den tekniska kön' : data.next.lane === 'paid' ? 'betalande kön' : 'gratiskön'}.</p>
          <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => {
            if (pagePaid === 1 && pageFree === 1 && pageTechnical === 1) void load()
            else { setPagePaid(1); setPageFree(1); setPageTechnical(1) }
          }}>Visa nästa ärende</button>
        </> : null}
        <p>Tekniska ärenden sorteras efter allvarlighetsgrad och sedan ålder, oavsett betalstatus. Ett tekniskt ärende med hög prioritet tas alltid först. För övriga ärenden har betalande förtur, och när båda köerna väntar får gratiskön minst var fjärde tur.</p>
        {(data.queues.technical ? ['technical', 'paid', 'free'] : ['paid', 'free']).sort((a, b) => Number(b === data.next?.lane) - Number(a === data.next?.lane)).map(lane => {
          const labels = {
            technical: ['Tekniska ärenden (efter allvarlighetsgrad)', 'Föregående tekniska', 'Nästa tekniska', setPageTechnical],
            paid: ['Betalande kunder', 'Föregående betalande', 'Nästa betalande', setPagePaid],
            free: ['Gratisanvändare', 'Föregående gratis', 'Nästa gratis', setPageFree],
          }[lane]
          return <QueueSection key={lane} title={labels[0]} queue={data.queues[lane]} emptyLabel="Inga väntande ärenden." previousLabel={labels[1]} nextLabel={labels[2]} onPage={labels[3]} admin={admin} chrome={chrome} busy={busy || loading} eligible onCommand={command} />
        })}
      </> : <>
        {data?.tickets?.length === 0 && <p>{chrome.empty}</p>}
        {(data?.tickets || []).map((ticket) => <Ticket key={`${ticket.id}:${ticket.version}`} ticket={ticket} admin={admin} chrome={chrome} busy={busy} eligible={data?.eligible === true || ticket.category === 'billing' || ticket.category === 'request_more_scans'} onCommand={command} />)}
      </>}
    </>}
    {opened && !admin && <>
      <header className="support-heading">
        <HeadsetIcon className="support-heading-icon" />
        <h2>{chrome.customerTitle}</h2>
      </header>
      {/* Order: support hours at the top, requests in the middle, new message at the bottom. */}
      <SupportHoursCard />
      {/* Report a problem: closed until the customer opens it. A report becomes
          an ordinary request under My messages. */}
      <ReportProblem language={language} onSent={() => { setCustomerTab('waiting'); void refreshCustomerSupportTickets() }} />
      {/* My messages: Waiting and Replied in one card, closed by default, so the
          message field stays in the same place however many requests there are. */}
      <details className="support-history" open={historyOpen} onToggle={(event) => setHistoryOpen(event.currentTarget.open)}>
        <summary className="support-history-head">
          <svg className="support-history-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z" /><path d="M17 9.5h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-3.5-3H12a2 2 0 0 1-2-2v-.5" /></svg>
          <span className="support-history-copy">
            <strong>{chrome.myMessages}</strong>
            <span>{chrome.myMessagesSummary.replace('{waiting}', String(waitingCount)).replace('{replied}', String(repliedCount))}</span>
          </span>
          {unreadTotal > 0 ? <span className="support-badge support-badge-green" aria-label={`${unreadTotal} ${chrome.unread}`}>{unreadTotal}</span> : null}
          <svg className="support-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </summary>
        {historyOpen ? <div className="support-history-body">
          <div className="support-tabs" aria-label={chrome.customerTitle}>
            <button type="button" className="support-tab" aria-pressed={customerTab === 'waiting'} onClick={() => setCustomerTab('waiting')}>
              {chrome.waitingTab} <span className="support-badge">{waitingCount}</span>
            </button>
            <button type="button" className="support-tab" aria-pressed={customerTab === 'replied'} onClick={() => setCustomerTab('replied')}>
              {chrome.repliedTab} <span className="support-badge">{repliedCount}</span>
            </button>
          </div>
          <div className="support-tickets">
            {visibleCustomerTickets.length === 0 && <p className="support-empty">{chrome.emptyFilter}</p>}
            {visibleCustomerTickets.map((ticket) => (
              <CustomerTicket
                key={ticket.id}
                ticket={ticket}
                userId={userId}
                chrome={chrome}
                language={language}
                busy={busy}
                eligible
                onCommand={async (body) => {
                  const sent = await command(body)
                  if (sent && body.action === 'reply') setCustomerTab('waiting')
                  return sent
                }}
              />
            ))}
          </div>
          {data?.pageCount > loadedPage ? (
            <button type="button" className="support-older" disabled={busy || loading} onClick={() => { void loadOlderCustomerTickets() }}>{chrome.olderRequests}</button>
          ) : null}
        </div> : null}
      </details>
      {(loadFailed || notice) && <p className={loadFailed ? 'support-notice support-notice-error' : 'support-notice'} role="status">{loadFailed ? chrome.error : notice}</p>}
      {sentAt && !loadFailed ? (
        <div className="support-sent" role="status" key={sentAt}>
          <svg className="support-sent-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.7 2.7L16 9.8" /></svg>
          <div>
            <strong>{chrome.sentTitle}</strong>
            <span>{chrome.sentText}</span>
          </div>
        </div>
      ) : null}
      {showComposer ? (
        <SupportMessageComposer
          id="support-new-message"
          value={message}
          onChange={(value) => { setMessage(value); requestId.current = null }}
          chrome={chrome}
          language={language}
          busy={busy}
          onSubmit={async (text) => {
            if (await sendCustomerMessage(text)) setMessage('')
          }}
        />
      ) : null}
    </>}
  </section>
}
