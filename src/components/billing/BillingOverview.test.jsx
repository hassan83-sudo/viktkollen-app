/* @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BillingOverview from './BillingOverview.jsx'

vi.mock('../../services/supabaseClient.js', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) } },
}))

function serve(overview, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ ok, overview }), ok, status: ok ? 200 : 503 })))
}

describe('BillingOverview', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows next charge, carry-over, extra scans and payment history', async () => {
    serve({
      carryover: 50,
      extraScans: 0,
      history: [{ amountMinor: 4900, at: '2026-12-03T10:00:00Z', carryover: 50, kind: 'upgrade', priceText: '49 kr/mån' }],
      nextCharge: { amountMinor: 1900, at: '2027-01-02T10:00:00Z', planChange: true, priceText: '19 kr/mån' },
    })
    render(<BillingOverview isAuthenticated />)
    expect(await screen.findByText(/19 kr den 2 januari 2027/)).toBeTruthy()
    expect(screen.getByText(/byte till 19 kr\/mån från nästa period/)).toBeTruthy()
    expect(screen.getByText(/50 överförda skanningar/)).toBeTruthy()
    expect(screen.getByText(/Inga separat köpta skanningar/)).toBeTruthy()
    expect(screen.getByText('Uppgradering 49 kr/mån')).toBeTruthy()
    expect(screen.getByText(/50 skanningar överfördes/)).toBeTruthy()
  })

  it('says so when nothing is due and the server is unavailable', async () => {
    serve({ carryover: 0, extraScans: 0, history: [], nextCharge: null })
    const { unmount } = render(<BillingOverview isAuthenticated />)
    expect(await screen.findByText('Ingen kommande debitering.')).toBeTruthy()
    expect(screen.getByText('Inga betalningar ännu.')).toBeTruthy()
    unmount()
    serve(null, false)
    render(<BillingOverview isAuthenticated />)
    expect(await screen.findByText('Betalningarna kunde inte hämtas just nu.')).toBeTruthy()
  })

  it('renders nothing when signed out', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { container } = render(<BillingOverview isAuthenticated={false} />)
    expect(container.textContent).toBe('')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
