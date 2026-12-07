import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../services/supabaseClient.js'
import BugMonitorPanel from './BugMonitorPanel.jsx'
import SecurityCenterPanel from './SecurityCenterPanel.jsx'
import SupportPanel from '../../features/aiHelp/SupportPanel.jsx'
import { requestSupport } from '../../features/aiHelp/supportClient.js'
import TestFeedbackAdminPanel from '../../features/testFeedback/TestFeedbackAdminPanel.jsx'
import PlanCommercialAdmin from './PlanCommercialAdmin.jsx'
import SumUpCheckoutInspectAdmin from './SumUpCheckoutInspectAdmin.jsx'
import './AdminPanel.css'

const ADMIN_SECTIONS = [
  { id: 'support', title: 'Kundtjänst', description: 'Se och svara på frågor', symbol: '◯' },
  { id: 'payments', title: 'Betalningar', description: 'Abonnemang och köp', symbol: '▣' },
  { id: 'users', title: 'Användare', description: 'Konton och behörigheter', symbol: '◎' },
  { id: 'system', title: 'Systemstatus', description: 'Säkerhet och tekniska fel', symbol: '⌁' },
]

const CATEGORY_LABELS = {
  billing: 'Betalning och abonnemang',
  technical: 'Tekniskt fel',
  account: 'Mitt konto',
  other: 'Appen och funktioner',
}

function ticketsFrom(data) {
  if (data?.queues) return [
    ...(data.queues.paid?.tickets || []),
    ...(data.queues.free?.tickets || []),
  ]
  return data?.tickets || []
}

function latestCustomerMessage(ticket) {
  return [...(ticket.thread || [])].reverse().find(item => item.role === 'customer')?.message || 'Nytt supportärende'
}

export default function BugMonitorAdminEntry() {
  const [token, setToken] = useState('')
  const [activePanel, setActivePanel] = useState('overview')
  const [supportData, setSupportData] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!supabase) return
      const { data } = await supabase.auth.getSession()
      const accessToken = data?.session?.access_token || ''
      if (!accessToken) return
      const response = await fetch('/api/billing/capability', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const payload = await response.json().catch(() => ({}))
      if (cancelled || !response.ok || payload?.billing_admin !== true) return
      setToken(accessToken)
    }
    load().catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!token) return
    let cancelled = false
    requestSupport({ admin: true, query: { pagePaid: 1, pageFree: 1 } })
      .then(result => { if (!cancelled && result.ok) setSupportData(result) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [token])

  const tickets = useMemo(
    () => ticketsFrom(supportData).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
    [supportData],
  )
  const today = new Date().toISOString().slice(0, 10)
  const waiting = supportData?.waiting || {}
  const metrics = [
    { label: 'Öppna ärenden', value: waiting.total ?? tickets.filter(ticket => ['open', 'in_progress'].includes(ticket.status)).length },
    { label: 'Nya i dag', value: tickets.filter(ticket => String(ticket.created_at || '').slice(0, 10) === today).length },
    { label: 'Betalande kö', value: waiting.paid ?? 0 },
    { label: 'Gratis kö', value: waiting.free ?? 0 },
  ]

  if (!token) return null

  return (
    <section className="admin-panel" aria-label="Adminpanel">
      <header className="admin-panel__header">
        {activePanel !== 'overview' ? (
          <button type="button" className="admin-panel__back" onClick={() => setActivePanel('overview')} aria-label="Tillbaka till Adminpanel">‹</button>
        ) : null}
        <div className="admin-panel__title"><h2>Adminpanel</h2></div>
        <div className="admin-panel__identity" aria-label="Administratör Hassan">
          <span className="admin-panel__shield" aria-hidden="true">✓</span>
          <span><strong>Hassan</strong><small>Administratör</small></span>
        </div>
      </header>

      {activePanel === 'overview' ? (
        <>
          <div className="admin-panel__metrics" aria-label="Administratörsöversikt">
            {metrics.map(metric => <div className="admin-panel__metric" key={metric.label}><small>{metric.label}</small><strong>{metric.value}</strong></div>)}
          </div>

          <nav className="admin-panel__grid" aria-label="Adminområden">
            {ADMIN_SECTIONS.map(section => (
              <button key={section.id} type="button" className="admin-panel__card" onClick={() => setActivePanel(section.id)}>
                <span className="admin-panel__card-symbol" aria-hidden="true">{section.symbol}</span>
                <span><strong>{section.title}</strong><small>{section.description}</small></span>
                <span className="admin-panel__chevron" aria-hidden="true">›</span>
              </button>
            ))}
          </nav>

          <section className="admin-panel__recent" aria-labelledby="latest-support-heading">
            <h3 id="latest-support-heading">Senaste supportärenden</h3>
            {tickets.length === 0 ? <p>Inga supportärenden just nu.</p> : tickets.slice(0, 3).map(ticket => (
              <article className="admin-panel__ticket" key={ticket.id}>
                <span className="admin-panel__avatar" aria-hidden="true">{CATEGORY_LABELS[ticket.category]?.slice(0, 1) || 'K'}</span>
                <span className="admin-panel__ticket-copy">
                  <strong>{CATEGORY_LABELS[ticket.category] || ticket.category}</strong>
                  <small>{latestCustomerMessage(ticket)}</small>
                </span>
                <span className={`admin-panel__badge admin-panel__badge--${ticket.status}`}>{ticket.status === 'open' ? 'Nytt' : ticket.status === 'in_progress' ? 'Öppet' : ticket.status === 'answered' ? 'Svarat' : 'Klart'}</span>
                <button type="button" className="admin-panel__reply" onClick={() => setActivePanel('support')}>Svara</button>
              </article>
            ))}
          </section>
        </>
      ) : (
        <div className="admin-panel__content">
          {activePanel === 'support' && <><div className="admin-panel__section-heading"><h3>Kundtjänst</h3><p>Öppna ett ärende och skicka svaret direkt till kunden.</p></div><SupportPanel admin /></>}
          {activePanel === 'payments' && <><div className="admin-panel__section-heading"><h3>Betalningar och abonnemang</h3></div><SumUpCheckoutInspectAdmin /></>}
          {activePanel === 'users' && <><div className="admin-panel__section-heading"><h3>Användare och behörigheter</h3></div><PlanCommercialAdmin /></>}
          {activePanel === 'system' && <><div className="admin-panel__section-heading"><h3>Systemstatus</h3></div><BugMonitorPanel token={token} /><SecurityCenterPanel token={token} /><TestFeedbackAdminPanel /></>}
        </div>
      )}
    </section>
  )
}
