/** @vitest-environment jsdom */
import { act, fireEvent, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import SupportPanel from './SupportPanel.jsx'
import { requestSupport } from './supportClient.js'
import { resetCustomerSupportPollerForTests } from './supportTicketPoller.js'

vi.mock('./supportClient.js', () => ({ requestSupport: vi.fn() }))

const pendingTicket = {
  id: '10000000-0000-4000-8000-000000000001',
  category: 'technical', priority: 'high', status: 'open', version: 1,
  notification_pending: true, created_at: '2026-10-17T12:00:00Z',
  thread: [{ role: 'customer', message: 'Testärende' }],
}

describe('admin support notification polling', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sv')
    vi.clearAllMocks()
    window.Notification = vi.fn()
    window.Notification.permission = 'granted'
    requestSupport.mockResolvedValue({ ok: true, pendingCount: 1, tickets: [pendingTicket] })
  })
  afterEach(() => { resetCustomerSupportPollerForTests(); cleanup(); vi.useRealTimers() })

  it('shows pending count and notifies only once for an unchanged ticket version', async () => {
    render(<SupportPanel admin />)
    await waitFor(() => expect(window.Notification).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('status').textContent).toContain('1')
    expect(window.Notification).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ tag: `viktkollen-support-${pendingTicket.id}` }))
    screen.getByRole('button', { name: /Uppdatera ärenden|Refresh tickets/ }).click()
    await waitFor(() => expect(requestSupport).toHaveBeenCalledTimes(2))
    expect(window.Notification).toHaveBeenCalledTimes(1)
  })

  it('does not notify for nonpending tickets', async () => {
    requestSupport.mockResolvedValue({ ok: true, pendingCount: 0, tickets: [{ ...pendingTicket, notification_pending: false }] })
    render(<SupportPanel admin />)
    await waitFor(() => expect(requestSupport).toHaveBeenCalled())
    expect(window.Notification).not.toHaveBeenCalled()
  })

  it('clears a temporary load failure after a successful refresh (admin)', async () => {
    requestSupport.mockResolvedValueOnce({ ok: false, code: 'SUPPORT_UNAVAILABLE' })
      .mockResolvedValueOnce({ ok: true, eligible: false, pendingCount: 0, tickets: [] })
      .mockResolvedValue({ ok: false, code: 'SUPPORT_UNAVAILABLE' })
    render(<SupportPanel admin />)
    const error = /Supporten kunde inte nås|Support is unavailable/
    await screen.findByText(error)
    screen.getByRole('button', { name: /Uppdatera ärenden|Refresh tickets/ }).click()
    await screen.findByText(/Inga ärenden\.|No tickets\./)
    expect(screen.queryByText(error)).toBeNull()
    screen.getByRole('button', { name: /Uppdatera ärenden|Refresh tickets/ }).click()
    await screen.findByText(error)
    expect(screen.queryByText(/Inga ärenden\.|No tickets\./)).toBeNull()
    expect(requestSupport).toHaveBeenCalledTimes(3)
  })

  it('retries a failed customer load without a refresh button', async () => {
    vi.useFakeTimers()
    requestSupport.mockResolvedValueOnce({ ok: false, code: 'SUPPORT_UNAVAILABLE' })
      .mockResolvedValue({ ok: true, eligible: false, tickets: [] })
    render(<SupportPanel />)
    screen.getByRole('button', { name: /Kontrollera supportåtkomst|Check support access/ }).click()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText(/Supporten kunde inte nås|Support is unavailable/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Uppdatera ärenden' })).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.queryByText(/Supporten kunde inte nås|Support is unavailable/)).toBeNull()
    // The requests sit in My messages, which is closed by default.
    fireEvent.click(screen.getByText(/^(My messages|Mina meddelanden)$/).closest('summary'))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText(/Inga ärenden här|No requests here|Inga ärenden|No tickets/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Kundtjänst|Customer support/ })).toBeTruthy()
  })
})
