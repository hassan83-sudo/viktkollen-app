/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PaymentMonitoringAdmin from './PaymentMonitoringAdmin.jsx'

function fetcher() {
  return vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, incidents: [], runs: [], alerts: {} }) }))
}
const posts = (mock) => mock.mock.calls.filter(([, init]) => init?.method === 'POST')

// Sprint 3 (29 Dec 2026): a real test alert needs an explicit confirmation.
describe('Payment Monitoring test alert', () => {
  afterEach(cleanup)

  it('sends nothing on the first press and nothing after Avbryt', async () => {
    const mock = fetcher()
    render(<PaymentMonitoringAdmin token="t" fetcher={mock} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Skicka syntetiskt testlarm' }))
    expect(screen.getByRole('alertdialog', { name: 'Skicka ett verkligt provlarm?' })).toBeTruthy()
    expect(posts(mock)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Avbryt' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(posts(mock)).toHaveLength(0)
  })

  it('sends the test alert only after Ja, skicka provlarmet', async () => {
    const mock = fetcher()
    render(<PaymentMonitoringAdmin token="t" fetcher={mock} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Skicka syntetiskt testlarm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ja, skicka provlarmet' }))
    await waitFor(() => expect(posts(mock)).toHaveLength(1))
    expect(JSON.parse(posts(mock)[0][1].body)).toMatchObject({ action: 'test_alert' })
  })
})
