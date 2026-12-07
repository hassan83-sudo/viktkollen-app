/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import SupportPanel from './SupportPanel.jsx'
import { requestSupport } from './supportClient.js'
import { unreadSupportReplies } from './supportUnread.js'
import { resetCustomerSupportPollerForTests } from './supportTicketPoller.js'

vi.mock('./supportClient.js', () => ({ requestSupport: vi.fn() }))

const tickets = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    category: 'technical',
    priority: 'normal',
    status: 'answered',
    version: 2,
    created_at: '2026-12-06T12:00:00Z',
    thread: [
      { role: 'customer', message: 'Appen startar inte' },
      { role: 'support', message: 'Starta om telefonen.' },
    ],
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    category: 'billing',
    priority: 'normal',
    status: 'open',
    version: 1,
    created_at: '2026-12-07T08:00:00Z',
    thread: [{ role: 'customer', message: 'Fakturan syns inte' }],
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    category: 'account',
    priority: 'low',
    status: 'resolved',
    version: 3,
    created_at: '2026-11-01T12:00:00Z',
    thread: [
      { role: 'customer', message: 'Byt e-post' },
      { role: 'support', message: 'Adressen är uppdaterad.' },
    ],
  },
]

describe('customer support tickets', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sv')
    window.localStorage.clear()
    vi.clearAllMocks()
    requestSupport.mockResolvedValue({ ok: true, eligible: true, tickets })
  })
  afterEach(() => { resetCustomerSupportPollerForTests(); cleanup(); vi.useRealTimers() })

  it('lists Mina ärenden first with status, unread count and a reply form below', async () => {
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await screen.findByText('Väntar på svar')
    expect(screen.getByRole('heading', { name: 'Mina ärenden' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Uppdatera ärenden' })).toBeNull()
    expect(screen.getByText('Besvarat')).toBeTruthy()
    expect(screen.getByText('Avslutat')).toBeTruthy()
    expect(screen.getAllByText('1 olästa svar')).toHaveLength(2)
    const myTickets = screen.getByLabelText('Mina ärenden')
    const form = screen.getByRole('form', { name: 'Nytt supportärende' })
    expect(myTickets.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opens the conversation, marks replies read and lets the customer answer', async () => {
    requestSupport.mockImplementation(async ({ command } = {}) => {
      if (command?.action === 'reply') return { ok: true, ticket: tickets[0] }
      return { ok: true, eligible: true, tickets }
    })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await screen.findByText('Besvarat')
    expect(unreadSupportReplies('acct-1', tickets[0])).toBe(1)
    const answered = [...document.querySelectorAll('.support-ticket')].find((el) => el.textContent.includes('Besvarat'))
    fireEvent.click(answered.querySelector('summary'))
    await screen.findByText('Starta om telefonen.')
    expect(unreadSupportReplies('acct-1', tickets[0])).toBe(0)
    expect(answered.getAttribute('data-ticket-id')).toBe(tickets[0].id)
    expect(answered.textContent).not.toContain(tickets[0].id)
    expect(answered.textContent).toMatch(/6 december 2026/)
    expect(answered.textContent).toMatch(/kl\./)
    expect(answered.querySelector('.support-bubble-you strong')?.textContent).toBe('Du')
    expect(answered.querySelector('.support-bubble-agent strong')?.textContent).toBe('Kundtjänst')
    expect(answered.querySelector('textarea')?.getAttribute('placeholder')).toBe('Skriv ditt svar här')
    const replyBox = screen.getAllByRole('textbox', { name: 'Meddelande' }).find((node) => node.closest('details'))
    fireEvent.change(replyBox, { target: { value: 'Tack, det fungerade.' } })
    fireEvent.submit(replyBox.closest('form'))
    await waitFor(() => expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({
      command: expect.objectContaining({ action: 'reply', message: 'Tack, det fungerade.' }),
    })))
  })

  it('refreshes customer tickets on the automatic interval', async () => {
    vi.useFakeTimers()
    requestSupport
      .mockResolvedValueOnce({ ok: true, eligible: true, tickets: [tickets[1]] })
      .mockResolvedValue({ ok: true, eligible: true, tickets })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Väntar på svar')).toBeTruthy()
    expect(screen.queryByText('Besvarat')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(screen.getByText('Besvarat')).toBeTruthy()
  })
})
