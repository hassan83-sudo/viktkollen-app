/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BugMonitorAdminEntry from './BugMonitorAdminEntry.jsx'

const getSession = vi.fn()

vi.mock('../../features/aiHelp/SupportPanel.jsx', () => ({
  default: ({ admin }) => <section aria-label={admin ? 'Support admin queue' : 'Customer support'} />,
}))

vi.mock('./PlanCommercialAdmin.jsx', () => ({
  default: () => <section aria-label="Planadministration" />,
}))

vi.mock('./SumUpCheckoutInspectAdmin.jsx', () => ({
  default: () => <section aria-label="Betalningsadministration" />,
}))

vi.mock('../../features/testFeedback/TestFeedbackAdminPanel.jsx', () => ({
  default: () => <section aria-label="Teståterkoppling" />,
}))

vi.mock('../../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: (...args) => getSession(...args),
    },
  },
}))

function mockCapability({ billingAdmin = true, status = 200 } = {}) {
  const fetchImpl = vi.fn(async (path) => {
    if (String(path) === '/api/billing/capability') {
      return { json: async () => ({ billing_admin: billingAdmin, ok: status === 200 }), ok: status === 200, status }
    }
    return { json: async () => ({ ok: false }), ok: false, status: 500 }
  })
  vi.stubGlobal('fetch', fetchImpl)
  return fetchImpl
}

describe('Adminpanel under Mer', () => {
  afterEach(() => {
    cleanup()
    getSession.mockReset()
    vi.unstubAllGlobals()
  })

  it('shows Hassan and opens the existing support queue first for a verified admin', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'admin-token' } } })
    const fetchImpl = mockCapability()
    render(<BugMonitorAdminEntry />)

    expect(await screen.findByRole('region', { name: 'Adminpanel' })).toBeTruthy()
    expect(screen.getByLabelText('Administratör Hassan')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Support admin queue' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Kundtjänst/ }).getAttribute('aria-pressed')).toBe('true')
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/billing/capability')
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer admin-token')
  })

  it('keeps payments, users and system tools in separate clear sections', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'admin-token' } } })
    mockCapability()
    render(<BugMonitorAdminEntry />)

    await screen.findByRole('region', { name: 'Adminpanel' })

    fireEvent.click(screen.getByRole('button', { name: /Betalningar/ }))
    expect(screen.getByRole('region', { name: 'Betalningsadministration' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Support admin queue' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Användare/ }))
    expect(screen.getByRole('region', { name: 'Planadministration' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Systemstatus/ }))
    expect(await screen.findByRole('region', { name: 'Säkerhetscentral' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'AI Bug Monitor' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Teståterkoppling' })).toBeTruthy()
  })

  it('stays hidden for a signed-in user who is not a billing admin', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'user-token' } } })
    const fetchImpl = mockCapability({ billingAdmin: false })
    render(<BugMonitorAdminEntry />)

    await waitFor(() => expect(fetchImpl).toHaveBeenCalled())
    expect(screen.queryByRole('region', { name: 'Adminpanel' })).toBeNull()
  })

  it('stays hidden when the capability check fails', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'admin-token' } } })
    const fetchImpl = mockCapability({ status: 500 })
    render(<BugMonitorAdminEntry />)

    await waitFor(() => expect(fetchImpl).toHaveBeenCalled())
    expect(screen.queryByRole('region', { name: 'Adminpanel' })).toBeNull()
  })

  it('stays hidden without a session and makes no request', async () => {
    getSession.mockResolvedValue({ data: { session: null } })
    const fetchImpl = mockCapability()
    render(<BugMonitorAdminEntry />)

    await waitFor(() => expect(getSession).toHaveBeenCalled())
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Adminpanel' })).toBeNull()
  })
})
