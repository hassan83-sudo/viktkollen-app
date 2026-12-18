/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlanUsagePanel from './PlanUsagePanel.jsx'
import { changeAppLanguage } from '../../i18n/index.js'

const getSession = vi.fn()

vi.mock('../../services/supabaseClient.js', () => ({
  supabase: {
    auth: {
      getSession: (...args) => getSession(...args),
    },
  },
}))

const snapshot = {
  period: { end: '2026-10-01T00:00:00.000Z' },
  plan: { name: 'Gratis', priceText: '0 kr/mån' },
  quotas: [
    { key: 'ai_coach', limit: 20, remaining: 16, used: 4 },
    { key: 'food_scan', limit: 5, remaining: 3, used: 2 },
    { key: 'body_scan', limit: 3, remaining: 2, used: 1 },
    { key: 'ai_eye', limit: 25, remaining: 18, used: 7 },
    { key: 'not_a_feature', limit: 1, remaining: 1, used: 0 },
  ],
  unlimited: [
    { key: 'friend_chat' },
    { key: 'voice_input' },
    { key: 'speech' },
    { key: 'gps' },
    { key: 'gps_live' },
    { key: 'sos' },
    { key: 'ai_ear' },
    { key: 'ready_avatar' },
  ],
}

function mockSnapshot(body, ok = true) {
  getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
  vi.stubGlobal('fetch', vi.fn(async () => ({
    json: async () => body,
    ok,
    status: ok ? 200 : 503,
  })))
}

describe('PlanUsagePanel', () => {
  afterEach(async () => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
    await changeAppLanguage('sv')
  })

  it('shows the server snapshot, reset date, and unlimited features without a purchase action', async () => {
    localStorage.setItem('viktkollen.plan', 'plan.prelim.sek.month.99')
    localStorage.setItem('plan_id', 'plan.prelim.sek.month.99')
    mockSnapshot({ ok: true, snapshot })
    const { container } = render(<PlanUsagePanel isAdmin isAuthenticated />)

    expect(await screen.findByText('AI-coach')).toBeTruthy()
    expect(screen.getByText('4 av 20 använda')).toBeTruthy()
    expect(screen.getByText('16 kvar')).toBeTruthy()
    expect(screen.getByText('AI Natur')).toBeTruthy()
    expect(screen.getAllByText('2 av 5 använda')).toHaveLength(2)
    expect(screen.getAllByText('3 kvar')).toHaveLength(2)
    expect(screen.getByText('1 av 3 använda')).toBeTruthy()
    expect(screen.getByText('2 kvar')).toBeTruthy()
    expect(screen.getByText('7 av 25 använda')).toBeTruthy()
    expect(screen.getByText('18 kvar')).toBeTruthy()
    expect(screen.getByText('Gratis')).toBeTruthy()
    expect(screen.getByText('0 kr/mån')).toBeTruthy()
    expect(screen.getByText('Kvoten återställs 1 oktober')).toBeTruthy()
    expect(screen.queryByText(/Tillgång till/)).toBeNull()
    expect(screen.getByText('Ingår utan användningsgräns')).toBeTruthy()
    expect(screen.getAllByText('Obegränsat')).toHaveLength(1)
    expect(screen.getByText('Vänchatt')).toBeTruthy()
    expect(screen.getByText('Röstinmatning')).toBeTruthy()
    expect(screen.getByText('Uppläsning')).toBeTruthy()
    expect(screen.getByText('GPS/platsdelning')).toBeTruthy()
    expect(screen.getByText('GPS Live')).toBeTruthy()
    expect(screen.getByText('SOS/trygghetsfunktioner')).toBeTruthy()
    expect(screen.getByText('AI-Örat')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /köp/i })).toBeNull()
    expect(screen.queryByText('99 kr/mån')).toBeNull()
    expect(container.textContent).not.toMatch(/ai\.text\.request|food\.scan|body\.scan|ai\.eye\.analysis|tts\.request|gps_standard|ready_avatar|smart_ai/)
    expect(container.querySelector('.plan-usage').scrollWidth).toBeLessThanOrEqual(390)
  })

  it('renders the subscription usage panel in English when English is selected', async () => {
    await changeAppLanguage('en')
    mockSnapshot({ ok: true, snapshot })
    const { container } = render(<PlanUsagePanel isAuthenticated />)

    expect(await screen.findByText('Subscription & usage')).toBeTruthy()
    expect(screen.getByText('Free')).toBeTruthy()
    expect(screen.getByText('SEK 0/month')).toBeTruthy()
    expect(screen.getByText('Food scan')).toBeTruthy()
    expect(screen.getByText('4 of 20 used')).toBeTruthy()
    expect(screen.getByText('16 remaining')).toBeTruthy()
    expect(container.textContent).not.toMatch(/[ÅÄÖåäö]/)
    await changeAppLanguage('sv')
  })

  it('shows only the shared food and nature meter for customers using the server limit', async () => {
    mockSnapshot({
      ok: true,
      snapshot: {
        ...snapshot,
        quotas: [
          { key: 'ai_coach', limit: 90, remaining: 90, used: 0 },
          { key: 'food_scan', limit: 150, remaining: 138, used: 12 },
          { key: 'body_scan', limit: 10, remaining: 10, used: 0 },
          { key: 'ai_eye', limit: 100, remaining: 100, used: 0 },
        ],
      },
    })
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'PlanUsagePanel.jsx'), 'utf8')
    render(<PlanUsagePanel isAuthenticated />)

    expect(await screen.findByText('Matscanning')).toBeTruthy()
    expect(screen.getByText('AI Natur')).toBeTruthy()
    expect(screen.getAllByText('12 av 150 använda')).toHaveLength(2)
    expect(screen.getAllByText('138 kvar')).toHaveLength(2)
    expect(screen.queryByText('AI-coach')).toBeNull()
    expect(screen.queryByText('Kroppsscanning')).toBeNull()
    expect(screen.queryByText('AI-Ögat')).toBeNull()
    expect(screen.queryByText('Ingår utan användningsgräns')).toBeNull()
    expect(source).not.toMatch(/limit:\s*150|150 kr|hardcoded/)
    expect(source).toMatch(/row\?\.limit/)
  })

  it('shows the paid access date separately from the calendar quota reset', async () => {
    mockSnapshot({
      ok: true,
      snapshot: {
        ...snapshot,
        access: { end: '2026-11-27T09:22:46.000Z' },
        period: { end: '2026-11-01T00:00:00.000Z' },
        plan: { name: '4 kr', priceText: '4 kr/mån' },
      },
    })
    render(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText('Kvoten återställs 1 november')).toBeTruthy()
    expect(screen.getByText('Tillgång till 27 november kl. 10:22')).toBeTruthy()
  })

  it('shows zero usage and an exhausted quota without a negative remainder', async () => {
    mockSnapshot({
      ok: true,
      snapshot: {
        ...snapshot,
        quotas: [
          { key: 'ai_coach', limit: 20, remaining: -4, used: 0 },
          { key: 'food_scan', limit: 5, remaining: 0, used: 5 },
        ],
      },
    })
    render(<PlanUsagePanel isAdmin isAuthenticated />)
    expect(await screen.findByText('0 av 20 använda')).toBeTruthy()
    expect(screen.getAllByText(/0 kvar/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('5 av 5 använda')).toHaveLength(2)
    expect(screen.getAllByText(/0 kvar\. Kvoten är slut/).length).toBeGreaterThan(1)
    expect(screen.queryByText(/-\d+ kvar/)).toBeNull()
  })

  it('stays safe when signed out or the server fails', async () => {
    const { rerender } = render(<PlanUsagePanel isAuthenticated={false} />)
    expect(screen.getByText('Logga in för att se abonnemang och användning.')).toBeTruthy()

    mockSnapshot({ ok: false }, false)
    rerender(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText('Abonnemanget kunde inte hämtas just nu.')).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByText('AI-coach')).toBeNull()
    })
  })

  it('keeps the usage panel inside a 390 px width', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'PlanUsagePanel.css'), 'utf8')
    expect(css).toMatch(/overflow-x:\s*hidden/)
    expect(css).toMatch(/max-width:\s*100%/)
  })

  it('shows unlimited food scanning for the owner instead of an exhausted quota', async () => {
    mockSnapshot({
      ok: true,
      snapshot: {
        ...snapshot,
        quotas: [
          { key: 'ai_coach', limit: 20, remaining: 16, used: 4 },
          { daily_cap: 100, key: 'food_scan', owner_unlimited: true, used_last_24h: 12 },
        ],
      },
    })
    render(<PlanUsagePanel isAuthenticated />)

    expect(await screen.findByText('Obegränsad matscanning – max 100 per 24 timmar')).toBeTruthy()
    expect(screen.getByText(/Obegränsad AI Natur – max 100 per 24 timmar/)).toBeTruthy()
    expect(screen.getAllByText(/12 de senaste 24 timmarna/)).toHaveLength(2)
    expect(screen.queryByText(/Kvoten är slut/)).toBeNull()
    expect(screen.queryByText('AI-coach')).toBeNull()
  })

  it('keeps the normal exhausted-quota text for regular users', async () => {
    mockSnapshot({
      ok: true,
      snapshot: { ...snapshot, quotas: [{ key: 'food_scan', limit: 5, remaining: 0, used: 5 }] },
    })
    render(<PlanUsagePanel isAuthenticated />)

    expect(await screen.findAllByText(/Kvoten är slut/)).toHaveLength(2)
    expect(screen.queryByText(/Obegränsad matscanning/)).toBeNull()
  })
})
