import { useCallback, useEffect, useRef, useState } from 'react'
import AdminBugGroupCard from './admin/AdminBugGroupCard.jsx'

// AI Bug Monitor in Adminpanel V2 (Sprint 3). Opens directly when Tekniska
// fel is chosen. Same endpoint, same admin token and the same 30-second
// refresh while the view is open as before; the backend is unchanged.

async function adminFetch(token, options = {}) {
  const response = await fetch('/api/bug-monitor', {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
  const payload = await response.json().catch(() => ({}))
  return { payload, response }
}

export default function BugMonitorPanel({ token }) {
  const [notice, setNotice] = useState('')
  const [overview, setOverview] = useState(null)
  const [investigations, setInvestigations] = useState({})
  const active = useRef(true)

  const load = useCallback(async () => {
    const result = await adminFetch(token).catch(() => null)
    if (!active.current) return
    if (!result?.response?.ok || result.payload?.ok !== true || !result.payload.summary) {
      setNotice('Felöversikten kunde inte läsas.')
      return
    }
    setNotice('')
    setOverview(result.payload)
  }, [token])

  useEffect(() => {
    active.current = true
    if (!token) return undefined
    const first = window.setTimeout(() => { void load() }, 0)
    const timer = window.setInterval(() => { void load() }, 30000)
    return () => { active.current = false; window.clearTimeout(first); window.clearInterval(timer) }
  }, [load, token])

  async function investigate(fingerprint) {
    setInvestigations((current) => ({ ...current, [fingerprint]: { state: 'loading' } }))
    const result = await adminFetch(token, {
      body: JSON.stringify({ action: 'plan', fingerprint }),
      method: 'POST',
    }).catch(() => null)
    if (!active.current) return
    const ok = result?.response?.ok && result.payload?.plan?.ok === true
    setInvestigations((current) => ({ ...current, [fingerprint]: ok ? { state: 'ready', plan: result.payload.plan } : { state: 'failed' } }))
  }

  const summary = overview?.summary
  const groups = Array.isArray(summary?.groups) ? summary.groups : []
  return <section className="admin-v2__bugs" aria-label="AI Bug Monitor">
    <div className="admin-v2__detail-head">
      <h3>AI Bug Monitor</h3>
      <p className="admin-v2__note">Grupperade tekniska fel. Bara en administratör kan läsa översikten. Uppdateras var 30:e sekund medan vyn är öppen. Allvarliga bekräftade fel mejlas även när panelen är stängd.</p>
    </div>
    {notice ? <p role="status" className="admin-v2__notice">{notice}</p> : null}
    {!summary && !notice ? <p role="status">Hämtar felöversikten…</p> : null}
    {summary ? <>
      <div className="admin-v2__stats admin-v2__stats--three" role="group" aria-label="Felöversikt">
        <div className="admin-v2__stat"><strong>{Number(summary.newCount) || 0}</strong><span>Nya fel</span></div>
        <div className="admin-v2__stat"><strong>{Number(summary.recurringCount) || 0}</strong><span>Återkommande</span></div>
        <div className="admin-v2__stat"><strong>{Number(summary.affectedCount) || 0}</strong><span>Drabbade användare</span></div>
      </div>
      {groups.length === 0 ? <p className="admin-v2__note">Inga tekniska fel är insamlade.</p> : <div className="admin-v2__bug-list">
        {groups.map((group) => <AdminBugGroupCard key={group.fingerprint} group={group} onInvestigate={investigate} investigation={investigations[group.fingerprint]} />)}
      </div>}
    </> : null}
  </section>
}
