/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlanUsagePanel from './PlanUsagePanel.jsx'
import { changeAppLanguage } from '../../i18n/index.js'
import { emitBillingChanged } from '../../services/billing/billingChanged.js'
import { buildUsageSnapshot } from '../../services/billing/usageSnapshot.js'

const getSession = vi.fn()

vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer session-token', userScope: 'user-1' }),
}))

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

    expect(await screen.findByText('AI Coach')).toBeTruthy()
    expect(screen.getByText('4 of 20 used')).toBeTruthy()
    expect(screen.getByText('16 remaining')).toBeTruthy()
    expect(screen.getByText('Discover Nature')).toBeTruthy()
    expect(screen.getAllByText('2 of 5 used')).toHaveLength(2)
    expect(screen.getAllByText('3 remaining')).toHaveLength(2)
    expect(screen.getByText('1 of 3 used')).toBeTruthy()
    expect(screen.getByText('2 remaining')).toBeTruthy()
    expect(screen.getByText('7 of 25 used')).toBeTruthy()
    expect(screen.getByText('18 remaining')).toBeTruthy()
    expect(screen.getByText('Free')).toBeTruthy()
    expect(screen.getByText('30 days · No automatic renewal')).toBeTruthy()
    expect(screen.queryByText('SEK 0 / 30 days')).toBeNull()
    expect(screen.getByText(/Quota resets October 1/)).toBeTruthy()
    expect(screen.queryByText(/Access until/)).toBeNull()
    expect(screen.getByText('Included without a usage limit')).toBeTruthy()
    expect(screen.getAllByText('Unlimited')).toHaveLength(1)
    expect(screen.getByText('Friend chat')).toBeTruthy()
    expect(screen.getByText('Voice input')).toBeTruthy()
    expect(screen.getByText('Read aloud')).toBeTruthy()
    expect(screen.getByText('GPS/location sharing')).toBeTruthy()
    expect(screen.getByText('GPS Live')).toBeTruthy()
    expect(screen.getByText('SOS/safety features')).toBeTruthy()
    expect(screen.getByText('AI Ear')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /köp/i })).toBeNull()
    expect(screen.queryByText('99 kr/mån')).toBeNull()
    expect(container.textContent).not.toMatch(/ai\.text\.request|food\.scan|body\.scan|ai\.eye\.analysis|tts\.request|gps_standard|ready_avatar|smart_ai/)
    expect(container.querySelector('.plan-usage').scrollWidth).toBeLessThanOrEqual(390)
  })

  it('renders the subscription usage panel in English when English is selected', async () => {
    await changeAppLanguage('en')
    mockSnapshot({ ok: true, snapshot })
    const { container } = render(<PlanUsagePanel isAuthenticated />)

    expect(await screen.findByText('Your plan')).toBeTruthy()
    expect(screen.getByText('Free')).toBeTruthy()
    expect(screen.getByText('30 days · No automatic renewal')).toBeTruthy()
    expect(screen.getByText('Scans')).toBeTruthy()
    expect(screen.queryByText('Discover Nature')).toBeNull()
    expect(screen.queryByText('Food scan')).toBeNull()
    expect(screen.getByText('2 of 5 used')).toBeTruthy()
    expect(screen.getByText('3 remaining')).toBeTruthy()
    expect(container.textContent).not.toMatch(/[ÅÄÖåäö]/)
    await changeAppLanguage('sv')
  })

  it('shows a copyable purchase number from the same checkout id used for withdrawal', async () => {
    await changeAppLanguage('en')
    const writeText = vi.fn()
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    mockSnapshot({
      ok: true,
      snapshot: {
        ...snapshot,
        purchases: [{ checkout_id: 'chk_abc123', purchased_at: '2026-12-14T09:00:00.000Z' }],
      },
    })
    render(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText(/chk_abc123/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copy purchase number' }))
    expect(writeText).toHaveBeenCalledWith('chk_abc123')
    await changeAppLanguage('sv')
  })

  it('shows only Scans for customers using the unchanged shared server limit', async () => {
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

    expect(await screen.findByText('Scans')).toBeTruthy()
    expect(screen.queryByText('Discover Nature')).toBeNull()
    expect(screen.queryByText('Food scan')).toBeNull()
    expect(screen.getAllByText('12 of 150 used')).toHaveLength(1)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('12')
    expect(screen.getAllByText('138 remaining')).toHaveLength(1)
    expect(screen.queryByText('AI Coach')).toBeNull()
    expect(screen.queryByText('Body scan')).toBeNull()
    expect(screen.queryByText('AI Vision')).toBeNull()
    expect(screen.queryByText('Included without a usage limit')).toBeNull()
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
    expect(await screen.findByText(/Quota resets November 1/)).toBeTruthy()
    expect(screen.getByText('SEK 4 / 30 days')).toBeTruthy()
    expect(screen.queryByText('4 kr')).toBeNull()
    expect(screen.queryByText('SEK 4')).toBeNull()
    expect(screen.getByText(/Access until November 27 at 10:22 AM/)).toBeTruthy()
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
    expect(await screen.findByText('0 of 20 used')).toBeTruthy()
    expect(screen.getAllByText(/0 remaining/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('5 of 5 used')).toHaveLength(2)
    expect(screen.getAllByText(/0 remaining\. Quota exhausted/).length).toBeGreaterThan(1)
    expect(screen.queryByText(/-\d+ remaining/)).toBeNull()
  })

  it('reloads the plan after a confirmed purchase elsewhere on the page', async () => {
    mockSnapshot({ ok: true, snapshot: { ...snapshot, plan: { name: 'Testplan before', priceText: 'before' } } })
    render(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText('Testplan before')).toBeTruthy()
    mockSnapshot({ ok: true, snapshot: { ...snapshot, plan: { name: 'Testplan after', priceText: 'after' } } })
    emitBillingChanged()
    expect(await screen.findByText('Testplan after')).toBeTruthy()
    expect(screen.queryByText('Testplan before')).toBeNull()
  })

  it('shows an active free trial with its end, scans used and left, and no quota reset', async () => {
    await changeAppLanguage('en')
    mockSnapshot({
      ok: true,
      snapshot: buildUsageSnapshot({
        accessPeriodEnd: '2027-01-25T18:04:00.000Z',
        entitlements: [{ enabled: true, feature: 'food.scan', limit_kind: 'NUMBER', limit_value: 5, unit: 'requests' }],
        now: new Date('2026-12-27T10:00:00.000Z'),
        period: { period_end: '2027-01-25T18:04:00.000Z', period_start: '2026-12-26T18:04:00.000Z', plan_id: 'plan.trial.30days', quota_window: 'subscription' },
        plan: { id: 'plan.trial.30days', price_minor: 0 },
        reservations: [{ actual_quantity: 1, feature: 'food.scan', period_start: '2026-12-26T18:04:00.000Z', quantity: 1, status: 'COMMITTED', unit: 'requests', created_at: '2026-12-27T09:00:00.000Z', plan_id: 'plan.trial.30days' }],
      }),
    })
    render(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText('Free trial')).toBeTruthy()
    expect(screen.getByText('30 days · No automatic renewal')).toBeTruthy()
    expect(screen.getByText(/Access until January 25 at 07:04 PM/)).toBeTruthy()
    expect(screen.getByText('4 remaining')).toBeTruthy()
    expect(screen.getByText('1 of 5 used')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('5')
    expect(screen.queryByText(/Quota resets/)).toBeNull()
    await changeAppLanguage('sv')
  })

  it('shows No active plan with the free trial offer only for eligible customers, without price, quota or bar', async () => {
    await changeAppLanguage('en')
    // The real API format: built by the same server function as /api/billing/usage.
    const freeSnapshot = buildUsageSnapshot({
      entitlements: [{ enabled: true, feature: 'food.scan', limit_kind: 'NUMBER', limit_value: 0, unit: 'requests' }],
      period: { period_end: '2027-01-01T00:00:00.000Z', period_start: '2026-12-01T00:00:00.000Z' },
      plan: { id: 'plan.free', price_minor: 0 },
    })
    expect(freeSnapshot.plan.id).toBe('plan.free')
    function mockFree(eligible) {
      getSession.mockResolvedValue({ data: { session: { access_token: 'session-token' } } })
      vi.stubGlobal('fetch', vi.fn(async (url) => ({
        json: async () => (String(url).startsWith('/api/billing/trial')
          ? { ok: true, trial: { eligible, used: !eligible } }
          : { ok: true, snapshot: freeSnapshot }),
        ok: true,
        status: 200,
      })))
    }
    mockFree(true)
    const { container, unmount } = render(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText('No active plan')).toBeTruthy()
    expect(await screen.findByText('Free trial available')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Start 30 days free' })).toBeTruthy()
    expect(screen.getByText(/Get 5 free scans to use within 30 days/)).toBeTruthy()
    for (const hidden of ['Free', '30 days · No automatic renewal', '0 of 0 used']) expect(screen.queryByText(hidden)).toBeNull()
    expect(screen.queryByText(/Quota resets|Quota exhausted/)).toBeNull()
    expect(container.querySelector('[role="progressbar"]')).toBeNull()
    unmount()

    mockFree(false)
    render(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText('No active plan')).toBeTruthy()
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some((call) => String(call[0]).startsWith('/api/billing/trial'))).toBe(true))
    expect(screen.queryByText('Free trial available')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Start 30 days free' })).toBeNull()
    await changeAppLanguage('sv')
  })

  it('stays safe when signed out or the server fails', async () => {
    const { rerender } = render(<PlanUsagePanel isAuthenticated={false} />)
    expect(screen.getByText('Sign in to view your subscription and usage.')).toBeTruthy()

    mockSnapshot({ ok: false }, false)
    rerender(<PlanUsagePanel isAuthenticated />)
    expect(await screen.findByText('Your subscription could not be loaded right now.')).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByText('AI Coach')).toBeNull()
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

    expect(await screen.findByText('Unlimited scans – max 100 per 24 hours')).toBeTruthy()
    expect(screen.queryByText(/Unlimited Food scan/)).toBeNull()
    expect(screen.getAllByText(/12 in the last 24 hours/)).toHaveLength(1)
    expect(screen.queryByText(/Quota exhausted/)).toBeNull()
    expect(screen.queryByText('AI Coach')).toBeNull()
  })

  it('keeps the normal exhausted-quota text for regular users', async () => {
    mockSnapshot({
      ok: true,
      snapshot: { ...snapshot, quotas: [{ key: 'food_scan', limit: 5, remaining: 0, used: 5 }] },
    })
    render(<PlanUsagePanel isAuthenticated />)

    expect(await screen.findAllByText(/Quota exhausted/)).toHaveLength(1)
    expect(screen.queryByText(/Unlimited Food scan/)).toBeNull()
  })
})
