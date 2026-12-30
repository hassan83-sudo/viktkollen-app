/** @vitest-environment jsdom */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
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
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('shows both queues, the real totals, and asks the server for the next page', async () => {
    render(<SupportPanel admin />)
    expect(await screen.findByText('Väntande totalt: 61. Tekniska: 0. Betalande: 60. Gratis: 1.')).toBeTruthy()
    expect(screen.getByLabelText('Betalande kunder')).toBeTruthy()
    expect(screen.getByLabelText('Gratisanvändare')).toBeTruthy()
    expect(screen.getByText('Väntande: 60. Sida 1 av 2.')).toBeTruthy()
    expect(screen.getByText('Väntande: 1. Sida 1 av 1.')).toBeTruthy()
    expect(screen.getByText('Gratiskön har nästa tur efter tre betalande ärenden.')).toBeTruthy()
    screen.getByRole('button', { name: 'Nästa betalande' }).click()
    await waitFor(() => expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({
      admin: true,
      query: { pagePaid: 2, pageFree: 1, pageTechnical: 1 },
    })))
    expect(await screen.findByText('Väntande: 60. Sida 2 av 2.')).toBeTruthy()
  })

  it('automatically puts the server-selected free turn first', async () => {
    const read = requestSupport.getMockImplementation()
    requestSupport.mockImplementation(async args => ({ ...await read(args), next: { id: freeTicket.id, lane: 'free', queueNumber: 1 } }))
    render(<SupportPanel admin />)
    await screen.findByText('Nästa ärende är könummer 1 i gratiskön.')
    const paid = screen.getByLabelText('Betalande kunder')
    const free = screen.getByLabelText('Gratisanvändare')
    expect(free.compareDocumentPosition(paid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('discards an older refresh response that arrives after a newer one', async () => {
    let finishOld
    const read = requestSupport.getMockImplementation()
    requestSupport.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
    render(<SupportPanel admin />)
    await waitFor(() => expect(requestSupport).toHaveBeenCalledTimes(1))
    screen.getByRole('button', { name: /Uppdatera ärenden|Refresh tickets/ }).click()
    await screen.findByText('Väntande totalt: 61. Tekniska: 0. Betalande: 60. Gratis: 1.')
    await act(async () => { finishOld({ ...await read({}), waiting: { paid: 999, free: 0, total: 999 } }) })
    expect(screen.queryByText(/Väntande totalt: 999/)).toBeNull()
    expect(screen.getByText('Väntande totalt: 61. Tekniska: 0. Betalande: 60. Gratis: 1.')).toBeTruthy()
  })

  it('polls updated numbers and totals without a manual refresh', async () => {
    vi.useFakeTimers()
    const read = requestSupport.getMockImplementation()
    let completed = false
    requestSupport.mockImplementation(async args => {
      const result = await read(args)
      return completed ? { ...result, waiting: { paid: 59, free: 1, total: 60 }, queues: { ...result.queues, paid: { ...result.queues.paid, waiting: 59, tickets: [{ ...paidTicket(2), queueNumber: 1 }] } } } : result
    })
    render(<SupportPanel admin />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Väntande totalt: 61. Tekniska: 0. Betalande: 60. Gratis: 1.')).toBeTruthy()
    completed = true
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(screen.getByText('Väntande totalt: 60. Tekniska: 0. Betalande: 59. Gratis: 1.')).toBeTruthy()
    expect(screen.getByLabelText('Betalande kunder').textContent).toContain('Kö 1')
    expect(screen.getByLabelText('Betalande kunder').textContent).not.toContain('Kö 2')
  })
})
