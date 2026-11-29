/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import SupportPanel from './SupportPanel.jsx'
import { requestSupport } from './supportClient.js'

vi.mock('./supportClient.js', () => ({ requestSupport: vi.fn() }))

const paidTicket = (queueNumber) => ({
  id: `10000000-0000-4000-8000-0000000000${queueNumber < 10 ? '0' : ''}${queueNumber}`.slice(0, 36),
  category: 'technical', priority: 'normal', status: 'open', version: 1,
  notification_pending: false, created_at: '2026-11-29T12:00:00Z', queueNumber, lane: 'paid',
  thread: [{ role: 'customer', message: 'Betalande' }],
})
const freeTicket = {
  id: '20000000-0000-4000-8000-000000000001',
  category: 'billing', priority: 'high', status: 'open', version: 1,
  notification_pending: false, created_at: '2026-11-29T10:00:00Z', queueNumber: 1, lane: 'free', due: true,
  thread: [{ role: 'customer', message: 'Gratis' }],
}

describe('support queue panel', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sv')
    vi.clearAllMocks()
    requestSupport.mockImplementation(async ({ query } = {}) => ({
      ok: true,
      pendingCount: 3,
      waiting: { paid: 60, free: 1, total: 61 },
      next: query?.pagePaid === 2 ? { id: freeTicket.id, lane: 'free', queueNumber: 1 } : { id: paidTicket(1).id, lane: 'paid', queueNumber: 1 },
      queues: {
        paid: {
          page: query?.pagePaid || 1, pageSize: 50, waiting: 60, pageCount: 2,
          tickets: [paidTicket(query?.pagePaid === 2 ? 51 : 1)],
        },
        free: { page: 1, pageSize: 50, waiting: 1, pageCount: 1, tickets: [freeTicket] },
      },
      tickets: [],
    }))
  })
  afterEach(() => cleanup())

  it('shows both queues, the real totals, and asks the server for the next page', async () => {
    render(<SupportPanel admin />)
    expect(await screen.findByText('Väntande totalt: 61. Betalande: 60. Gratis: 1.')).toBeTruthy()
    expect(screen.getByLabelText('Betalande kunder')).toBeTruthy()
    expect(screen.getByLabelText('Gratisanvändare')).toBeTruthy()
    expect(screen.getByText('Väntande: 60. Sida 1 av 2.')).toBeTruthy()
    expect(screen.getByText('Väntande: 1. Sida 1 av 1.')).toBeTruthy()
    expect(screen.getByText('Ska tas före nyare betalande ärenden.')).toBeTruthy()
    screen.getByRole('button', { name: 'Nästa betalande' }).click()
    await waitFor(() => expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({
      admin: true,
      query: { pagePaid: 2, pageFree: 1 },
    })))
    expect(await screen.findByText('Väntande: 60. Sida 2 av 2.')).toBeTruthy()
  })
})
