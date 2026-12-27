/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import SupportPanel from './SupportPanel.jsx'
import { requestSupport } from './supportClient.js'
import { unreadSupportReplies } from './supportUnread.js'
import { resetCustomerSupportPollerForTests } from './supportTicketPoller.js'

vi.mock('./supportClient.js', () => ({ requestSupport: vi.fn() }))

async function openMessages() {
  const head = await screen.findByText(/^(My messages|Mina meddelanden)$/)
  fireEvent.click(head.closest('summary'))
  return screen.findByRole('button', { name: /Waiting|Väntar/ })
}

const tickets = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    ticket_number: 102,
    category: 'technical',
    priority: 'normal',
    status: 'answered',
    version: 2,
    created_at: '2026-12-06T12:00:00Z',
    updated_at: '2026-12-06T12:05:00Z',
    thread: [
      { role: 'customer', message: 'Appen startar inte' },
      { role: 'support', message: 'Starta om telefonen.' },
    ],
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    ticket_number: 104,
    category: 'billing',
    priority: 'normal',
    status: 'open',
    version: 1,
    created_at: '2026-12-07T08:00:00Z',
    updated_at: '2026-12-07T08:00:00Z',
    thread: [{ role: 'customer', message: 'Fakturan syns inte' }],
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    ticket_number: 101,
    category: 'account',
    priority: 'low',
    status: 'resolved',
    version: 3,
    created_at: '2026-11-01T12:00:00Z',
    updated_at: '2026-11-02T12:00:00Z',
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
    requestSupport.mockResolvedValue({ ok: true, eligible: true, tickets, page: 1, pageCount: 1 })
  })
  afterEach(() => { resetCustomerSupportPollerForTests(); cleanup(); vi.useRealTimers() })

  it('matches Tips & Updates width on mobile', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'SupportCustomer.css'), 'utf8')
    expect(css).toMatch(/@media \(max-width: 560px\) \{[\s\S]*?\.support-shell \{[\s\S]*?max-width:\s*none/)
  })

  it('shows Waiting and Replied tabs, ticket numbers and hides conversations until opened', async () => {
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await openMessages()
    expect(screen.getByRole('heading', { name: /Kundtjänst|Customer support/ })).toBeTruthy()
    expect(screen.queryByText('Mina ärenden')).toBeNull()
    expect(screen.queryByText('Nytt supportärende')).toBeNull()
    expect(screen.queryByText(/olästa svar/i)).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByPlaceholderText(/Write here|Skriv här/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Send message|Skicka meddelande/ })).toBeTruthy()
    expect(screen.getByText(/0 \/ 5/)).toBeTruthy()
    expect(screen.getByText("We're here to help")).toBeTruthy()
    expect(screen.getByText('Available every day')).toBeTruthy()
    // One headset icon only: at Customer support, not in the help card.
    expect(document.querySelectorAll('.support-hours-head svg')).toHaveLength(0)
    expect(document.querySelectorAll('.support-heading svg')).toHaveLength(1)
    expect(screen.getByText('09:00 – 22:00')).toBeTruthy()
    expect(screen.getByText('#104')).toBeTruthy()
    expect(screen.queryByText('Appen startar inte')).toBeNull()
    expect(screen.queryByText(tickets[1].id)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Replied|Besvarade/ }))
    expect(screen.getByText('#102')).toBeTruthy()
    expect(document.querySelector('.support-ticket-card .support-badge-green')?.textContent).toBe('1')
    expect(screen.queryByText('Starta om telefonen.')).toBeNull()
  })

  it('puts support hours at the top, requests in the middle and the new message at the bottom', async () => {
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await openMessages()
    const shell = document.querySelector('.support-shell')
    const order = ['.support-heading', '.support-hours', '.support-history', '.support-tabs', '.support-tickets', 'textarea']
      .map((selector) => shell.querySelector(selector))
    expect(order.every(Boolean)).toBe(true)
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(shell.querySelectorAll('.support-hours')).toHaveLength(1)
  })

  it('shows a Request more scans request under its own title', async () => {
    requestSupport.mockResolvedValue({ ok: true, eligible: true, page: 1, pageCount: 1, tickets: [
      { ...tickets[0], id: 'scan-request', ticket_number: 114, category: 'request_more_scans', status: 'open' },
    ] })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await openMessages()
    expect(await screen.findByText('Request more scans')).toBeTruthy()
    expect(screen.getByText('#114')).toBeTruthy()
  })

  it('opens the conversation, marks replies read and lets the customer answer', async () => {
    requestSupport.mockImplementation(async ({ command } = {}) => {
      if (command?.action === 'reply') return { ok: true, ticket: tickets[0] }
      return { ok: true, eligible: true, tickets, page: 1, pageCount: 1 }
    })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await openMessages()
    expect(unreadSupportReplies('acct-1', tickets[0])).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /Replied|Besvarade/ }))
    const answered = [...document.querySelectorAll('.support-ticket-card')].find((el) => el.textContent.includes('#102'))
    fireEvent.click(answered.querySelector('summary'))
    await screen.findByText('Starta om telefonen.')
    expect(unreadSupportReplies('acct-1', tickets[0])).toBe(0)
    expect(answered.getAttribute('data-ticket-id')).toBe(tickets[0].id)
    expect(answered.textContent).not.toContain(tickets[0].id)
    expect(answered.querySelector('.support-bubble-wrap-you .support-bubble-label')?.textContent).toMatch(/You|Du/)
    expect(answered.querySelector('.support-bubble-wrap:not(.support-bubble-wrap-you) .support-bubble-label')?.textContent).toMatch(/Customer support|Kundtjänst/)
    const replyBox = answered.querySelector('textarea')
    fireEvent.change(replyBox, { target: { value: 'Thanks, that worked.' } })
    fireEvent.submit(replyBox.closest('form'))
    await waitFor(() => expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({
      command: expect.objectContaining({ action: 'reply', message: 'Thanks, that worked.' }),
    })))
  })

  it('creates a general support ticket, clears the composer, and keeps the text after a failed send', async () => {
    requestSupport.mockImplementation(async ({ command } = {}) => {
      if (command?.action === 'create' && command.message === 'fail me') return { ok: false, code: 'SUPPORT_UNAVAILABLE' }
      if (command?.action === 'create') return { ok: true, ticket: { ...tickets[1], ticket_number: 105 } }
      return { ok: true, eligible: true, tickets, page: 1, pageCount: 1 }
    })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    const box = await screen.findByPlaceholderText(/Write here|Skriv här/)
    fireEvent.change(box, { target: { value: 'fail me' } })
    fireEvent.submit(box.closest('form'))
    await screen.findByText(/Supporten kunde inte nås|Support is unavailable/)
    expect(box.value).toBe('fail me')
    fireEvent.change(box, { target: { value: 'I need help with my account.' } })
    fireEvent.submit(box.closest('form'))
    await waitFor(() => expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({
      command: expect.objectContaining({ action: 'create', category: 'other', message: 'I need help with my account.' }),
    })))
    await waitFor(() => expect(screen.getByPlaceholderText(/Write here|Skriv här/).value).toBe(''))
  })

  it('refreshes customer tickets on the automatic interval', async () => {
    vi.useFakeTimers()
    requestSupport
      .mockResolvedValueOnce({ ok: true, eligible: true, tickets: [tickets[1]], page: 1, pageCount: 1 })
      .mockResolvedValue({ ok: true, eligible: true, tickets, page: 1, pageCount: 1 })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    fireEvent.click(screen.getByText(/^(My messages|Mina meddelanden)$/).closest('summary'))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('#104')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Replied|Besvarade/ }))
    expect(screen.queryByText('#102')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(screen.getByText('#102')).toBeTruthy()
  })

  it('counts the requests under both tabs, also 0, and keeps the count after a reply is read', async () => {
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    const waiting = await openMessages()
    const replied = screen.getByRole('button', { name: /Replied|Besvarade/ })
    expect(waiting.querySelector('.support-badge').textContent).toBe('1')
    expect(replied.querySelector('.support-badge').textContent).toBe('2')
    expect(replied.querySelector('.support-badge-green')).toBeNull()
    fireEvent.click(replied)
    const answered = [...document.querySelectorAll('.support-ticket-card')].find((el) => el.textContent.includes('#102'))
    fireEvent.click(answered.querySelector('summary'))
    await screen.findByText('Starta om telefonen.')
    expect(replied.querySelector('.support-badge').textContent).toBe('2')
  })

  it('shows 0 on both tabs when there are no requests', async () => {
    requestSupport.mockResolvedValue({ ok: true, eligible: true, tickets: [], page: 1, pageCount: 1 })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    const waiting = await openMessages()
    expect(waiting.querySelector('.support-badge').textContent).toBe('0')
    expect(screen.getByRole('button', { name: /Replied|Besvarade/ }).querySelector('.support-badge').textContent).toBe('0')
  })

  it('shows "Message sent" for 5 seconds after a message was sent, and not after a failure', async () => {
    requestSupport.mockImplementation(async ({ command } = {}) => {
      if (command?.action === 'create') return { ok: true, ticket: { ...tickets[1], id: 'new' } }
      return { ok: true, eligible: true, tickets, page: 1, pageCount: 1 }
    })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await openMessages()
    const box = screen.getByPlaceholderText(/Write here|Skriv här/)
    fireEvent.change(box, { target: { value: 'Hello' } })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fireEvent.click(screen.getByRole('button', { name: /Send message|Skicka meddelande/ }))
    const banner = await screen.findByText(/Message sent|Meddelandet skickat/)
    const card = banner.closest('.support-sent')
    expect(card.textContent).toMatch(/We'll get back to you as soon as possible\.|Vi återkommer så snart som möjligt\./)
    expect(card.querySelector('svg')).toBeTruthy()
    // Under My messages, above the message field.
    expect(document.querySelector('.support-history').compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card.compareDocumentPosition(document.querySelector('textarea')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText('Your request is saved. The reply will appear here.')).toBeNull()
    // Let React start the 5-second timer, then move the clock past it.
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
    await waitFor(() => expect(document.querySelector('.support-sent')).toBeNull())
  })

  it('shows no confirmation when sending fails', async () => {
    requestSupport.mockImplementation(async ({ command } = {}) => {
      if (command?.action === 'create') return { ok: false, code: 'ERROR' }
      return { ok: true, eligible: true, tickets, page: 1, pageCount: 1 }
    })
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    await openMessages()
    fireEvent.change(screen.getByPlaceholderText(/Write here|Skriv här/), { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: /Send message|Skicka meddelande/ }))
    await waitFor(() => expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({ command: expect.objectContaining({ action: 'create' }) })))
    expect(document.querySelector('.support-sent')).toBeNull()
  })

  it('keeps My messages closed by default with both counts, and the message field in place', async () => {
    render(<SupportPanel userId="acct-1" initiallyOpened />)
    const head = await screen.findByText(/^(My messages|Mina meddelanden)$/)
    const history = head.closest('details.support-history')
    expect(history.open).toBe(false)
    await waitFor(() => expect(history.querySelector('.support-history-copy span').textContent).toMatch(/^1 (waiting|väntar) · 2 (replied|besvarade)$/))
    // Closed: no tabs and no requests between the card and the message field.
    expect(document.querySelector('.support-tabs')).toBeNull()
    expect(document.querySelector('.support-ticket-card')).toBeNull()
    expect(history.nextElementSibling.querySelector('textarea') || history.parentElement.querySelector('textarea')).toBeTruthy()
    // Unread reply notice stays visible on the closed card.
    expect(Number(history.querySelector('summary .support-badge-green')?.textContent)).toBeGreaterThan(0)
    fireEvent.click(head.closest('summary'))
    await screen.findByRole('button', { name: /Waiting|Väntar/ })
    expect(document.querySelectorAll('.support-history .support-ticket-card').length).toBe(1)
  })
})
