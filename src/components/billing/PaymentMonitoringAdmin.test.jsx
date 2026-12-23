/* @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import PaymentMonitoringAdmin from './PaymentMonitoringAdmin.jsx'

afterEach(() => cleanup())

const listPayload = {
  ok: true,
  incidents: [{
    incidentId: 'a6f0c1c6-1111-4222-8333-444455556666', kind: 'paid_not_activated', title: 'Betald men inte aktiverad plan',
    severity: 'critical', category: 'technical', status: 'open', purchaseRef: 'co_paid', amountMinor: 1900, currency: 'SEK',
    errorCode: null, paymentStatus: 'PAID', accountRef: '11111111', detail: 'SumUp visar betalt.', synthetic: false,
    occurredAt: '2026-12-23T14:30:00Z', email: { state: 'sent', sentAt: '2026-12-23T14:35:00Z' },
  }],
  runs: [{ run_id: 3, trigger: 'schedule', started_at: '2026-12-23T14:35:00Z', finished_at: '2026-12-23T14:35:02Z', ok: true }],
  renewalWorker: { schedule: 'Dagligen 03:15 UTC', lastAttempt: null },
  alerts: { configured: true, missing: [] },
}

it('shows incidents with purchase number, amount, status and e-mail state', async () => {
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => listPayload }))
  render(<PaymentMonitoringAdmin token="admin-token" fetcher={fetcher} />)
  expect(await screen.findByText('Betald men inte aktiverad plan')).toBeTruthy()
  expect(screen.getByText('co_paid')).toBeTruthy()
  expect(screen.getByText(/19,00 SEK/)).toBeTruthy()
  expect(screen.getByText('Aktiva via Resend')).toBeTruthy()
  expect(fetcher.mock.calls[0][1].headers.Authorization).toBe('Bearer admin-token')
})

it('changes the case status and filters by severity through the admin API', async () => {
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => listPayload }))
  render(<PaymentMonitoringAdmin token="admin-token" fetcher={fetcher} />)
  fireEvent.change(await screen.findByLabelText('Status för Betald men inte aktiverad plan'), { target: { value: 'investigating' } })
  await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === 'POST' && JSON.parse(init.body).status === 'investigating')).toBe(true))
  fireEvent.change(screen.getByLabelText('Allvarlighetsgrad'), { target: { value: 'critical' } })
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => String(url).includes('severity=critical'))).toBe(true))
})

it('renders nothing without an admin token', () => {
  const { container } = render(<PaymentMonitoringAdmin token="" />)
  expect(container.textContent).toBe('')
})
