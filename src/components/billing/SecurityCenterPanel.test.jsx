/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import SecurityCenterPanel from './SecurityCenterPanel.jsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SecurityCenterPanel', () => {
  it('displays server events without treating an empty list as proof of safety', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, events: [{ id: 1, type: 'API_RATE_LIMITED', severity: 'medium', feature: 'api', occurred_at: '2026-10-17T12:00:00Z' }] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SecurityCenterPanel token="test-token" />)
    expect(await screen.findByText('Anropsgräns eller kvot (429)')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledWith('/api/security-center', expect.objectContaining({
      headers: { Authorization: 'Bearer test-token' }, cache: 'no-store',
    }))
  })

  it('shows how often a merged event happened and keeps polling without a page reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let events = []
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, events }) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SecurityCenterPanel token="test-token" />)
    expect(await screen.findByText(/Inga registrerade händelser/)).toBeTruthy()
    events = [{ id: 2, type: 'API_RATE_LIMITED', severity: 'medium', feature: 'api', occurred_at: '2026-10-17T12:00:00Z', last_seen_at: '2026-10-17T12:00:40Z', event_count: 7 }]
    await vi.advanceTimersByTimeAsync(30000)
    expect(await screen.findByText(/7 gånger/)).toBeTruthy()
    expect(screen.getByText(/17 okt/).textContent).toMatch(/Avvisat av serverregel · Medel · Server-API · 17 okt/)
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2)
    vi.useRealTimers()
  })

  it('alerts admin if security monitoring cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')))
    render(<SecurityCenterPanel token="test-token" />)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('kan inte läsas'))
  })

  it('does not falsely claim a clean security state for zero events', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ ok: true, events: [] }),
    }))
    render(<SecurityCenterPanel token="test-token" />)
    expect(await screen.findByText(/bekräftar inte att alla säkerhetskontroller är aktiva/)).toBeTruthy()
  })
})
