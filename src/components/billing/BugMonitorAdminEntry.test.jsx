/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BugMonitorAdminEntry from './BugMonitorAdminEntry.jsx'

const getSession = vi.fn()
const requestSupport = vi.fn()

vi.mock('../../features/aiHelp/SupportPanel.jsx', () => ({ default: ({ admin }) => <section aria-label={admin ? 'Support admin queue' : 'Customer support'} /> }))
vi.mock('../../features/aiHelp/supportClient.js', () => ({ requestSupport: (...args) => requestSupport(...args) }))
vi.mock('./PlanCommercialAdmin.jsx', () => ({ default: () => <section aria-label="Planadministration" /> }))
vi.mock('./SumUpCheckoutInspectAdmin.jsx', () => ({ default: () => <section aria-label="Betalningsadministration" /> }))
vi.mock('../../features/testFeedback/TestFeedbackAdminPanel.jsx', () => ({ default: () => <section aria-label="Teståterkoppling" /> }))
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { getSession: (...args) => getSession(...args) } } }))

function mockCapability({ billingAdmin = true, status = 200 } = {}) {
  const fetchImpl = vi.fn(async path => String(path) === '/api/billing/capability'
    ? { json: async () => ({ billing_admin: billingAdmin }), ok: status === 200, status }
    : { json: async () => ({ ok: false }), ok: false, status: 500 })
  vi.stubGlobal('fetch', fetchImpl)
  return fetchImpl
}

describe('Adminpanel under Mer', () => {
  afterEach(() => { cleanup(); getSession.mockReset(); requestSupport.mockReset(); vi.unstubAllGlobals() })

  it('shows the approved dashboard with live support summary', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'admin-token' } } })
    requestSupport.mockResolvedValue({ ok: true, waiting: { total: 1, paid: 1, free: 0 }, queues: { paid: { tickets: [{ id:'1', category:'billing', status:'open', created_at:new Date().toISOString(), thread:[{ role:'customer', message:'Hur startar jag ett abonnemang?' }] }] }, free: { tickets: [] } } })
    mockCapability()
    render(<BugMonitorAdminEntry />)
    expect(await screen.findByRole('region', { name: 'Adminpanel' })).toBeTruthy()
    expect(screen.getByLabelText('Administratör Hassan')).toBeTruthy()
    expect(await screen.findByText('Senaste supportärenden')).toBeTruthy()
    expect(screen.getByText('Hur startar jag ett abonnemang?')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Support admin queue' })).toBeNull()
  })

  it('opens each existing admin tool from the two-column dashboard', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'admin-token' } } })
    requestSupport.mockResolvedValue({ ok: true, waiting: { total:0, paid:0, free:0 }, tickets:[] })
    mockCapability()
    render(<BugMonitorAdminEntry />)
    await screen.findByRole('region', { name: 'Adminpanel' })
    fireEvent.click(screen.getByRole('button', { name: /Kundtjänst/ }))
    expect(screen.getByRole('region', { name: 'Support admin queue' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tillbaka till Adminpanel' }))
    fireEvent.click(screen.getByRole('button', { name: /Betalningar/ }))
    expect(screen.getByRole('region', { name: 'Betalningsadministration' })).toBeTruthy()
  })

  it('stays hidden without server-verified admin permission', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'user-token' } } })
    const fetchImpl=mockCapability({ billingAdmin:false })
    render(<BugMonitorAdminEntry />)
    await waitFor(() => expect(fetchImpl).toHaveBeenCalled())
    expect(screen.queryByRole('region', { name:'Adminpanel' })).toBeNull()
  })
})
