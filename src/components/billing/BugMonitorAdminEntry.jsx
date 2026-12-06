import { useEffect, useState } from 'react'
import { supabase } from '../../services/supabaseClient.js'
import BugMonitorPanel from './BugMonitorPanel.jsx'
import SecurityCenterPanel from './SecurityCenterPanel.jsx'
import SupportPanel from '../../features/aiHelp/SupportPanel.jsx'
import TestFeedbackAdminPanel from '../../features/testFeedback/TestFeedbackAdminPanel.jsx'
import PlanCommercialAdmin from './PlanCommercialAdmin.jsx'
import SumUpCheckoutInspectAdmin from './SumUpCheckoutInspectAdmin.jsx'
import './AdminPanel.css'

const ADMIN_SECTIONS = [
  {
    id: 'support',
    title: 'Kundtjänst',
    description: 'Se och svara på frågor',
    symbol: '○',
  },
  {
    id: 'payments',
    title: 'Betalningar',
    description: 'Abonnemang och köp',
    symbol: '▣',
  },
  {
    id: 'users',
    title: 'Användare',
    description: 'Konton och behörigheter',
    symbol: '◎',
  },
  {
    id: 'system',
    title: 'Systemstatus',
    description: 'Säkerhet och tekniska fel',
    symbol: '⌁',
  },
]

// Servern avgör om panelen visas. Varje underliggande admin-API
// kontrollerar samma behörighet igen vid varje anrop.
export default function BugMonitorAdminEntry() {
  const [token, setToken] = useState('')
  const [activePanel, setActivePanel] = useState('support')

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
    return () => {
      cancelled = true
    }
  }, [])

  if (!token) return null

  return (
    <section className="admin-panel" aria-label="Adminpanel">
      <header className="admin-panel__header">
        <div>
          <p className="eyebrow">Viktkollen</p>
          <h2>Adminpanel</h2>
          <p>All administration samlad på ett ställe.</p>
        </div>
        <div className="admin-panel__identity" aria-label="Administratör Hassan">
          <span className="admin-panel__shield" aria-hidden="true">✓</span>
          <span><strong>Hassan</strong><small>Administratör</small></span>
        </div>
      </header>

      <div className="admin-panel__status" role="status">
        <span aria-hidden="true" />
        Serververifierad administratör
      </div>

      <nav className="admin-panel__grid" aria-label="Adminområden">
        {ADMIN_SECTIONS.map((section) => (
          <button
            key={section.id}
            type="button"
            className={`admin-panel__card${activePanel === section.id ? ' admin-panel__card--active' : ''}`}
            aria-pressed={activePanel === section.id}
            onClick={() => setActivePanel(section.id)}
          >
            <span className="admin-panel__card-symbol" aria-hidden="true">{section.symbol}</span>
            <span>
              <strong>{section.title}</strong>
              <small>{section.description}</small>
            </span>
            <span className="admin-panel__chevron" aria-hidden="true">›</span>
          </button>
        ))}
      </nav>

      <div className="admin-panel__content">
        {activePanel === 'support' && (
          <>
            <div className="admin-panel__section-heading">
              <p className="eyebrow">Frågor från kunder</p>
              <h3>Kundtjänst</h3>
              <p>Öppna ett ärende, skriv svaret och skicka det direkt till kundens ärendetråd.</p>
            </div>
            <SupportPanel admin />
          </>
        )}

        {activePanel === 'payments' && (
          <>
            <div className="admin-panel__section-heading">
              <p className="eyebrow">Ekonomi</p>
              <h3>Betalningar och abonnemang</h3>
              <p>Kontrollera köp och SumUp-betalningar utan att lämna adminpanelen.</p>
            </div>
            <SumUpCheckoutInspectAdmin />
          </>
        )}

        {activePanel === 'users' && (
          <>
            <div className="admin-panel__section-heading">
              <p className="eyebrow">Kunder</p>
              <h3>Användare och behörigheter</h3>
              <p>Hantera de befintliga plan- och kundinställningarna.</p>
            </div>
            <PlanCommercialAdmin />
          </>
        )}

        {activePanel === 'system' && (
          <>
            <div className="admin-panel__section-heading">
              <p className="eyebrow">Drift</p>
              <h3>Systemstatus</h3>
              <p>Säkerhet, tekniska fel och teståterkoppling finns samlat här.</p>
            </div>
            <BugMonitorPanel token={token} />
            <SecurityCenterPanel token={token} />
            <TestFeedbackAdminPanel />
          </>
        )}
      </div>
    </section>
  )
}
