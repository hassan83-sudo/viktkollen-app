import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { normalizeLanguageCode, getLanguageDefinition } from '../../i18n/languages.js'
import { requestSupport } from './supportClient.js'
import {
  compareCustomerTickets,
  customerTicketStatus,
  markSupportRead,
  publishSupportTickets,
  unreadSupportReplies,
} from './supportUnread.js'
import { refreshCustomerSupportTickets, subscribeCustomerSupportTickets } from './supportTicketPoller.js'
import { formatSupportDateTime } from './supportPresentation.js'
import { supportChrome } from './supportChrome.js'
import ConfirmDialog from '../../components/a11y/ConfirmDialog.jsx'

const supportHours = {
  "sv": [
    "Kundtjänst – alla dagar i veckan",
    "Vi finns vanligtvis tillgängliga mellan kl. 09.00 och 22.00.",
    "Vi försöker svara inom 30 minuter, men ibland kan det ta upp till 24 timmar."
  ],
  "en": [
    "Customer service – every day",
    "We are usually available from 09:00 to 22:00.",
    "We aim to reply within 30 minutes, but it may take up to 24 hours."
  ],
  "es": [
    "Atención al cliente – todos los días",
    "Normalmente estamos disponibles de 09:00 a 22:00.",
    "Intentamos responder en 30 minutos, pero podemos tardar hasta 24 horas."
  ],
  "ar": [
    "خدمة العملاء – كل أيام الأسبوع",
    "نتوفر عادةً من الساعة 09:00 إلى 22:00.",
    "نحاول الرد خلال 30 دقيقة، وقد يستغرق الرد حتى 24 ساعة."
  ],
  "zh-CN": [
    "客户服务 – 每天开放",
    "我们通常每天09:00至22:00提供服务。",
    "我们尽量在30分钟内回复，但最长可能需要24小时。"
  ]
}

function Ticket({ ticket, admin, chrome, onCommand, busy, eligible }) {
  const [reply, setReply] = useState('')
  const [priority, setPriority] = useState(ticket.priority)
  const [status, setStatus] = useState(ticket.status)
  return <article className="app-information" aria-label={`${chrome.title} ${ticket.id}`}>
    <h4>{chrome[ticket.category]} · {chrome[ticket.status]} · {chrome[ticket.priority]}</h4>
    <small>{Number.isInteger(ticket.queueNumber) ? `Kö ${ticket.queueNumber} · ` : ''}{ticket.id} · {ticket.created_at}</small>
    {ticket.due ? <p>Gratiskön har nästa tur efter tre betalande ärenden.</p> : null}
    {ticket.thread.map((item, index) => <p key={index}><strong>{chrome[item.role]}:</strong> {item.message}</p>)}
    {admin && <form onSubmit={(event) => { event.preventDefault(); onCommand({ action: 'update', ticketId: ticket.id, version: ticket.version, priority, status }) }}>
      <label>{chrome.priority}<select value={priority} onChange={(e) => setPriority(e.target.value)}>{['high','normal','low'].map((value) => <option key={value} value={value}>{chrome[value]}</option>)}</select></label>
      <label>{chrome.status}<select value={status} onChange={(e) => setStatus(e.target.value)}>{['open','in_progress','answered','resolved'].map((value) => <option key={value} value={value}>{chrome[value]}</option>)}</select></label>
      <button className="secondary-button" disabled={busy}>{chrome.save}</button>
    </form>}
    {(admin || eligible) && <form onSubmit={async (event) => { event.preventDefault(); if (await onCommand({ action: 'reply', ticketId: ticket.id, version: ticket.version, message: reply })) setReply('') }}>
      <label>{chrome.message}<textarea value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} placeholder={chrome.placeholder} /></label>
      <button className="secondary-button" disabled={busy || !reply.trim()}>{chrome.reply}</button>
    </form>}
  </article>
}

function CustomerTicket({ ticket, userId, chrome, language, onCommand, busy, eligible }) {
  const [open, setOpen] = useState(false)
  const [reply, setReply] = useState('')
  const unread = unreadSupportReplies(userId, ticket)
  const status = customerTicketStatus(ticket)
  useEffect(() => {
    if (open && userId) markSupportRead(userId, ticket)
  }, [open, userId, ticket])
  return <details className="support-ticket" data-ticket-id={ticket.id} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>
      <span className="support-ticket-title">{chrome[ticket.category]}</span>
      <span className={`support-ticket-status support-ticket-status-${status}`}>{chrome[status]}</span>
      {unread > 0 && <span className="support-ticket-unread">{unread} {chrome.unread}</span>}
    </summary>
    <p className="support-ticket-when">{formatSupportDateTime(ticket.created_at, language)}</p>
    <div className="support-thread">
      {ticket.thread.map((item, index) => {
        const fromYou = item.role === 'customer'
        return <p key={index} className={fromYou ? 'support-bubble support-bubble-you' : 'support-bubble support-bubble-agent'}>
          <strong>{fromYou ? chrome.you : chrome.agent}</strong>
          <span>{item.message}</span>
        </p>
      })}
    </div>
    {eligible && <form onSubmit={async (event) => { event.preventDefault(); if (await onCommand({ action: 'reply', ticketId: ticket.id, version: ticket.version, message: reply })) setReply('') }}>
      <label>{chrome.message}<textarea value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} placeholder={chrome.replyPlaceholder} /></label>
      <button className="secondary-button" disabled={busy || !reply.trim()}>{chrome.reply}</button>
    </form>}
  </details>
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
  const hours = supportHours[language] || supportHours.en
  const [opened, setOpened] = useState(admin || initiallyOpened)
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  const [loadFailed, setLoadFailed] = useState(false)
  const [message, setMessage] = useState('')
  const [category, setCategory] = useState('technical')
  const [delayHours, setDelayHours] = useState(10)
  const [selectedTickets, setSelectedTickets] = useState([])
  const [bulkAudience, setBulkAudience] = useState('waiting')
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [pagePaid, setPagePaid] = useState(1)
  const [pageFree, setPageFree] = useState(1)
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
      const result = await requestSupport({ admin, query: admin ? { pagePaid, pageFree } : null })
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
      setData(result)
      if (admin && result.queues) {
        setPagePaid(result.queues.paid.page)
        setPageFree(result.queues.free.page)
      }
      if (!admin) publishSupportTickets(result.tickets || [])
      setLoadFailed(false)
    } finally {
      if (sequence === loadSequence.current) { inFlight.current = false; if (active.current) setLoading(false) }
    }
  }, [admin, pagePaid, pageFree])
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
      setData(payload)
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
      setNotice(chrome.saved)
      await load()
      return true
    } finally { if (active.current) setBusy(false) }
  }

  const queueView = admin && data?.queues?.paid && data?.queues?.free
  const visibleTickets = queueView
    ? [...(data.queues.paid.tickets || []), ...(data.queues.free.tickets || [])]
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

  const hoursBlock = !admin && <><p><strong>{hours[0]}</strong></p><p>{hours[1]}</p><p>{hours[2]}</p></>
  const newTicketForm = !admin && data && <form aria-label={chrome.newTicket} onSubmit={async (event) => {
    event.preventDefault()
    requestId.current ||= crypto.randomUUID()
    if (await command({ action: 'create', requestId: requestId.current, category: data.eligible ? category : 'billing', message })) { setMessage(''); requestId.current = null }
  }}>
    <h4>{chrome.newTicket}</h4>
    <label><select aria-label={chrome.title} disabled={busy} value={data.eligible ? category : 'billing'} onChange={(e) => { setCategory(e.target.value); requestId.current = null }}>{(data.eligible ? ['billing','technical','account','other'] : ['billing']).map((value) => <option key={value} value={value}>{chrome[value]}</option>)}</select></label>
    <label>{chrome.message}<textarea disabled={busy} value={message} maxLength={2000} placeholder={chrome.placeholder} onChange={(e) => { setMessage(e.target.value); requestId.current = null }} /></label>
    <button className="secondary-button" disabled={busy || !message.trim()}>{chrome.create}</button>
  </form>

  return <section className="app-information support-panel" aria-label={admin ? chrome.adminTitle : chrome.title} dir={getLanguageDefinition(language).direction} lang={language}>
    <h3>{admin ? chrome.adminTitle : chrome.myTickets}</h3>
    {!opened && hoursBlock}
    {!opened && <p>{chrome.policy}</p>}
    {!opened && <button type="button" className="secondary-button" onClick={() => setOpened(true)}>{chrome.check}</button>}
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
        <p>Väntande totalt: {data.waiting?.total ?? 0}. Betalande: {data.waiting?.paid ?? 0}. Gratis: {data.waiting?.free ?? 0}.</p>
        {data.next?.queueNumber ? <>
          <p>Nästa ärende är könummer {data.next.queueNumber} i {data.next.lane === 'paid' ? 'betalande kön' : 'gratiskön'}.</p>
          <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => {
            if (pagePaid === 1 && pageFree === 1) void load()
            else { setPagePaid(1); setPageFree(1) }
          }}>Visa nästa ärende</button>
        </> : null}
        <p>Betalande har förtur. När båda köerna väntar får gratiskön minst var fjärde tur.</p>
        {['paid', 'free'].sort((a, b) => Number(b === data.next?.lane) - Number(a === data.next?.lane)).map(lane => <QueueSection key={lane} title={lane === 'paid' ? 'Betalande kunder' : 'Gratisanvändare'} queue={data.queues[lane]} emptyLabel="Inga väntande ärenden." previousLabel={lane === 'paid' ? 'Föregående betalande' : 'Föregående gratis'} nextLabel={lane === 'paid' ? 'Nästa betalande' : 'Nästa gratis'} onPage={lane === 'paid' ? setPagePaid : setPageFree} admin={admin} chrome={chrome} busy={busy || loading} eligible={data?.eligible === true} onCommand={command} />)}
      </> : <>
        {data?.tickets?.length === 0 && <p>{chrome.empty}</p>}
        {(data?.tickets || []).map((ticket) => <Ticket key={`${ticket.id}:${ticket.version}`} ticket={ticket} admin={admin} chrome={chrome} busy={busy} eligible={data?.eligible === true || ticket.category === 'billing' || ticket.category === 'request_more_scans'} onCommand={command} />)}
      </>}
    </>}
    {opened && !admin && <>
      {(loadFailed || notice) && <p role="status">{loadFailed ? chrome.error : notice}</p>}
      <div className="support-my-tickets" aria-label={chrome.myTickets}>
        {data?.tickets?.length === 0 && <p>{chrome.empty}</p>}
        {customerTickets.map((ticket) => <CustomerTicket key={ticket.id} ticket={ticket} userId={userId} chrome={chrome} language={language} busy={busy} eligible={data?.eligible === true || ticket.category === 'billing' || ticket.category === 'request_more_scans'} onCommand={command} />)}
      </div>
      {newTicketForm}
      {hoursBlock}
    </>}
  </section>
}
