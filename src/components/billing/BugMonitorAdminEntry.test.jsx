/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BugMonitorAdminEntry from './BugMonitorAdminEntry.jsx'

const getSession = vi.fn(), requestSupport = vi.fn(), listTestFeedback = vi.fn()
vi.mock('../../features/aiHelp/SupportPanel.jsx', () => ({ default: () => <section aria-label="Support admin queue" /> }))
vi.mock('../../features/aiHelp/supportClient.js', () => ({ requestSupport: (...args) => requestSupport(...args) }))
vi.mock('./PlanCommercialAdmin.jsx', () => ({ default: () => <section aria-label="Planadministration" /> }))
vi.mock('./SumUpCheckoutInspectAdmin.jsx', () => ({ default: () => <section aria-label="Betalningsadministration" /> }))
vi.mock('./SecurityCenterPanel.jsx', () => ({ default: () => <section aria-label="Security Center" /> }))
vi.mock('../../features/testFeedback/TestFeedbackAdminPanel.jsx', () => ({ default: ({ natureOnly, excludeNature }) => natureOnly ? <section aria-label="Naturfeedbacklista" /> : excludeNature ? <section aria-label="Testfeedback utan naturfeedback" /> : <section aria-label="Testfeedback med naturfeedback" /> }))
vi.mock('../../features/testFeedback/testFeedbackClient.js', () => ({ listTestFeedback: (...args) => listTestFeedback(...args) }))
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { getSession: (...args) => getSession(...args) } } }))

const now = new Date().toISOString()
function setup({ bugMonitor = null, security = null, tickets } = {}) {
  listTestFeedback.mockResolvedValue({ ok: true, reports: [] })
  getSession.mockResolvedValue({ data: { session: { access_token: 'token' } } })
  const fetchMock = vi.fn(async (url) => {
    if (String(url).includes('/api/bug-monitor')) return bugMonitor ? { ok: true, json: async () => ({ ok: true, summary: bugMonitor }) } : { ok: false, json: async () => ({ ok: false }) }
    if (String(url).includes('/api/security-center')) return security ? { ok: true, json: async () => ({ ok: true, events: security }) } : { ok: false, json: async () => ({ ok: false }) }
    return { ok: true, json: async () => ({ billing_admin: true }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  requestSupport.mockResolvedValue({ ok: true, waiting: { total: 2, paid: 1, free: 1 }, queues: { paid: { tickets: tickets || [{ id: '1', version: 1, category: 'billing', status: 'open', created_at: now, thread: [{ role: 'customer', message: 'Min fråga' }] }] }, free: { tickets: [] } } })
  return fetchMock
}

describe('Adminpanel V2', () => {
  afterEach(() => { cleanup(); getSession.mockReset(); requestSupport.mockReset(); listTestFeedback.mockReset(); vi.unstubAllGlobals(); vi.useRealTimers() })

  it('counts only active nature reports and opens the dedicated list', async () => {
    setup()
    listTestFeedback.mockResolvedValue({ ok: true, reports: [{ features: ['other'], comment: 'Nature scan feedback\nAnswer: No, incorrect', status: 'open' }, { features: ['other'], comment: 'Nature scan feedback\nAnswer: Yes, correct', status: 'resolved' }, { features: ['other'], comment: 'Other feedback', status: 'open' }] })
    render(<BugMonitorAdminEntry />)
    const row = await screen.findByRole('button', { name: /AI-träffsäkerhet.*1 öppna/ })
    fireEvent.click(row)
    expect(screen.getByRole('region', { name: 'Naturfeedbacklista' })).toBeTruthy()
  })

  it('opens AI Bug Monitor directly from Tekniska fel without repeating Naturfeedback', async () => {
    setup({ bugMonitor: { affectedCount: 1, newCount: 1, recurringCount: 0, groups: [{ fingerprint: 'timeout-1', feature: 'food-scan', errorType: 'timeout', severity: 'medium', status: 'new', count: 2, affectedCount: 1 }] } })
    render(<BugMonitorAdminEntry />)
    fireEvent.click(await screen.findByRole('button', { name: /^Tekniska fel\. AI Bug Monitor/ }))
    expect(screen.getByRole('region', { name: 'AI Bug Monitor' })).toBeTruthy()
    expect(await screen.findByRole('article', { name: 'Tidsgränsen överskreds · Matskanning' })).toBeTruthy()
    expect(screen.queryByText('Tekniska detaljer').closest('details').open).toBe(false)
    expect(screen.getByRole('region', { name: 'Testfeedback utan naturfeedback' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Testfeedback med naturfeedback' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Naturfeedbacklista' })).toBeNull()
  })

  it('opens the queue from a counter and filters it', async () => {
    setup()
    render(<BugMonitorAdminEntry />)
    fireEvent.click(await screen.findByRole('button', { name: /Öppna ärenden: 2/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Betalande kö' }))
    expect(screen.getByRole('region', { name: 'Betalande kö' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Betalande kö' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('opens the selected ticket directly and sends the reply', async () => {
    setup()
    render(<BugMonitorAdminEntry />)
    await screen.findByText('Min fråga')
    fireEvent.click(screen.getByRole('button', { name: 'Svara' }))
    expect(screen.getByRole('region', { name: 'Svara på supportärende' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Meddelande'), { target: { value: 'Mitt svar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Skicka svar' }))
    await waitFor(() => expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({ command: expect.objectContaining({ action: 'reply', ticketId: '1', message: 'Mitt svar' }) })))
  })

  it('gives Request more scans its own filter and counter and states the limit to loaded tickets', async () => {
    setup({ tickets: [
      { id: 'a', version: 1, category: 'request_more_scans', status: 'open', created_at: now, thread: [{ role: 'customer', message: 'Fler skanningar tack' }] },
      { id: 'b', version: 1, category: 'billing', status: 'open', created_at: now, thread: [{ role: 'customer', message: 'Betalning' }] },
    ] })
    render(<BugMonitorAdminEntry />)
    fireEvent.click(await screen.findByRole('button', { name: /Fler skanningar: 1 \(bland inlästa\)/ }))
    const list = screen.getByRole('region', { name: 'Request more scans' })
    expect(within(list).getByText(/Fler skanningar tack/)).toBeTruthy()
    expect(within(list).queryByText(/Betalning$/)).toBeNull()
    expect(screen.getByRole('note').textContent).toMatch(/inlästa öppna ärendena.*Inga skanningar tilldelas automatiskt/)
  })

  it('shows Ej tillgängligt instead of zero when a source cannot be read', async () => {
    setup()
    render(<BugMonitorAdminEntry />)
    expect(await screen.findByRole('button', { name: 'Tekniska fel: Ej tillgängligt' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hög prioritet: Ej tillgängligt' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Security & Abuse Monitoring.*Ej tillgängligt/ })).toBeTruthy()
  })

  it('fetches the overview once when it opens and again only on Uppdatera', async () => {
    const fetchMock = setup()
    render(<BugMonitorAdminEntry />)
    await screen.findByText(/Hämtad /)
    expect(listTestFeedback).toHaveBeenCalledTimes(1)
    const bugCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/api/bug-monitor')).length
    expect(bugCalls()).toBe(1)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
    expect(listTestFeedback).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /Uppdatera/ }))
    await waitFor(() => expect(listTestFeedback).toHaveBeenCalledTimes(2))
    expect(bugCalls()).toBe(2)
  })

  it('shows Security & Abuse with blocked events, the inactive hook and unavailable signals', async () => {
    setup({ security: [{ type: 'QUOTA_BYPASS_ATTEMPT', event_count: 3, last_seen_at: now }, { type: 'API_RATE_LIMITED', event_count: 2, last_seen_at: now }] })
    render(<BugMonitorAdminEntry />)
    fireEvent.click(await screen.findByRole('button', { name: /Security & Abuse Monitoring.*2 anropsgräns eller kvot \(429\) · 3 nekad åtkomst.*5 avvisade/ }))
    const view = screen.getByRole('region', { name: 'Security och Abuse Monitoring' })
    expect(within(view).getByText('Engångsmejlsspärr').closest('.admin-v2__sec-row').textContent).toMatch(/Förberedd, inte aktiverad.*Ej aktiv/)
    expect(within(view).getByText('Misstänkta multipla konton').closest('.admin-v2__sec-row').textContent).toMatch(/Ej tillgängligt/)
    expect(within(view).getAllByText('Anropsgräns eller kvot (429)').find((element) => element.tagName === 'SPAN').closest('.admin-v2__stat').textContent).toMatch(/^2/)
    expect(within(view).getByText('Nekad åtkomst').closest('.admin-v2__stat').textContent).toMatch(/^3/)
    expect(within(view).getByRole('note').textContent).toMatch(/Totalt 5 avvisade anrop i 2 hämtade händelserader.*inte bevis på attack.*Preview och Production delar databas/)
    expect(within(view).getAllByText('Kvotförsök').find((element) => element.tagName === 'B').closest('.admin-v2__sec-row').textContent).toMatch(/3 försök.*Blockerad/)
    expect(screen.getByRole('region', { name: 'Security Center' })).toBeTruthy()
  })

  it('shows the high-priority bug group as text and icon, not by colour alone', async () => {
    setup({ bugMonitor: { affectedCount: 2, newCount: 1, recurringCount: 0, groups: [{ fingerprint: 'render-x', feature: 'camera', errorType: 'render', severity: 'high', status: 'new', count: 4, affectedCount: 2, appVersion: '1.0' }] } })
    render(<BugMonitorAdminEntry />)
    expect(await screen.findByRole('button', { name: /Hög prioritet: 1/ })).toBeTruthy()
    expect(screen.getByText('Allvarligt fel · Vyn kunde inte visas · Kamera').closest('[role="status"]').textContent).toMatch(/▲.*Hög/)
  })
})
