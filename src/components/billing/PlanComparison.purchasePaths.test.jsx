/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPlanComparison } from '../../services/billing/planComparison.js'
import { defaultPlanCatalog } from '../../services/billing/planCatalog.js'
import PlanComparison from './PlanComparison.jsx'
import { changeAppLanguage } from '../../i18n/index.js'

const { openHostedCheckout } = vi.hoisted(() => ({ openHostedCheckout: vi.fn() }))
vi.mock('../../services/billing/checkoutReturn.js', async () => {
  const actual = await vi.importActual('../../services/billing/checkoutReturn.js')
  return { ...actual, openHostedCheckout }
})
const getSession = vi.fn()
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { getSession: (...args) => getSession(...args) } } }))

const PRICES = [12, 19, 29, 39, 49]
const SCANS = { 12: 150, 19: 250, 29: 400, 39: 550, 49: 700 }
const forSale = (currentPlanId) => buildPlanComparison({
  currentPlanId,
  plans: defaultPlanCatalog.map((plan) => ({ ...plan, enabled_for_sale: plan.price_minor > 0 })),
})

function serve({ comparison, subscription, subscriptionStatus = 200 }) {
  getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { id: 'customer', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } } } } })
  const fetchMock = vi.fn(async (url) => {
    const path = String(url)
    if (path === '/api/billing/checkout' || path === '/api/billing/upgrade') {
      return { ok: true, status: 202, json: async () => ({ checkoutId: 'chk_1', hostedCheckoutUrl: 'https://checkout.sumup.com/pay/page-1' }) }
    }
    if (path === '/api/billing/subscription') {
      if (subscriptionStatus !== 200) return { ok: false, status: subscriptionStatus, json: async () => ({ ok: false }) }
      return { ok: true, status: 200, json: async () => ({ ok: true, accessGranted: Boolean(subscription), subscription }) }
    }
    if (path.startsWith('/api/billing/quota')) return { ok: true, status: 200, json: async () => ({ ok: true, quota: { remaining: 100 } }) }
    return { ok: true, status: 200, json: async () => ({ ok: true, comparison, public_auto_renew_available: true }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const trial = { status: 'TRIALING', plan_id: 'plan.trial.30days', current_period_end: '2027-01-20T10:00:00Z', access_until: '2027-01-20T10:00:00Z', cancel_at_period_end: true }
const paid = (price) => ({ status: 'ACTIVE', plan_id: `plan.prelim.sek.month.${price}`, current_period_end: '2027-01-26T11:31:00Z', access_until: '2027-01-26T11:31:00Z', cancel_at_period_end: true })

afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  openHostedCheckout.mockClear()
  await changeAppLanguage('sv')
})

describe('purchases from every starting point (27 Dec 2026)', () => {
  for (const [label, subscription, current] of [
    ['no plan', null, 'plan.free'],
    ['an active free trial', trial, 'plan.trial.30days'],
    ['an expired plan', null, 'plan.free'],
  ]) {
    it(`buys all five paid plans directly from ${label}, through the new-purchase API`, async () => {
      await changeAppLanguage('en')
      for (const price of PRICES) {
        const fetchMock = serve({ comparison: forSale(current), subscription })
        render(<PlanComparison isAuthenticated />)
        fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${SCANS[price]} scans`) }))
        // The purchase information shows the chosen plan's price.
        expect(document.body.textContent).toContain(`SEK ${price} per 30 dagar`)
        fireEvent.click(screen.getByRole('button', { name: `Continue with SEK ${price}` }))
        await waitFor(() => expect(openHostedCheckout).toHaveBeenCalledWith('https://checkout.sumup.com/pay/page-1'))
        const call = fetchMock.mock.calls.find(([url]) => url === '/api/billing/checkout')
        expect(JSON.parse(call[1].body)).toMatchObject({ offer_key: `sek-${price * 100}`, payment_mode: 'one_time', billing_country: 'SE' })
        expect(fetchMock.mock.calls.some(([url]) => url === '/api/billing/upgrade')).toBe(false)
        cleanup()
        openHostedCheckout.mockClear()
      }
    })
  }

  it('upgrades through the upgrade API for all ten combinations, with Upgrade now for SEK X', async () => {
    await changeAppLanguage('en')
    let combinations = 0
    for (const from of PRICES) {
      for (const to of PRICES.filter((price) => price > from)) {
        const fetchMock = serve({ comparison: forSale(`plan.prelim.sek.month.${from}`), subscription: paid(from) })
        render(<PlanComparison isAuthenticated />)
        fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${SCANS[to]} scans`) }))
        fireEvent.click(screen.getByRole('checkbox', { name: /upgrade now/i }))
        fireEvent.click(screen.getByRole('button', { name: `Upgrade now for SEK ${to}` }))
        await waitFor(() => expect(openHostedCheckout).toHaveBeenCalled())
        const call = fetchMock.mock.calls.find(([url]) => url === '/api/billing/upgrade')
        expect(JSON.parse(call[1].body)).toMatchObject({ offer_key: `sek-${to * 100}`, payment_mode: 'one_time' })
        expect(fetchMock.mock.calls.some(([url]) => url === '/api/billing/checkout')).toBe(false)
        combinations += 1
        cleanup()
        openHostedCheckout.mockClear()
      }
    }
    expect(combinations).toBe(10)
  })

  it('marks the current paid plan and offers no purchase or immediate downgrade on a one-time period', async () => {
    await changeAppLanguage('en')
    for (const from of PRICES) {
      serve({ comparison: forSale(`plan.prelim.sek.month.${from}`), subscription: paid(from) })
      render(<PlanComparison isAuthenticated />)
      await screen.findByRole('radio', { name: new RegExp(`^${SCANS[from]} scans`) })
      expect(screen.getAllByText('Current plan').length).toBeGreaterThan(0)
      expect(screen.queryByRole('button', { name: /Continue with|Upgrade now/ })).toBeNull()
      for (const lower of PRICES.filter((price) => price < from)) {
        fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${SCANS[lower]} scans`) }))
        // One-time periods have no renewal to change; the existing note explains it.
        expect(screen.queryByRole('button', { name: /Continue with|Upgrade now/ })).toBeNull()
      }
      cleanup()
    }
  })

  it('schedules all ten downgrades on a verified renewal for the next period, never as a checkout', async () => {
    await changeAppLanguage('en')
    let combinations = 0
    for (const from of PRICES) {
      for (const to of PRICES.filter((price) => price < from)) {
        const subscription = { plan_id: `plan.prelim.sek.month.${from}`, status: 'ACTIVE', current_period_end: '2027-01-02T00:00:00Z', access_until: '2027-01-02T05:15:00Z', cancel_at_period_end: false }
        getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { id: 'customer', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } } } } })
        const comparison = forSale(`plan.prelim.sek.month.${from}`)
        const request = vi.fn(async (url, options) => {
          if (url === '/api/ai-help') {
            expect(JSON.parse(options.body)).toEqual({ confirmAction: 'plan_change', confirmed: true, planId: `plan.prelim.sek.month.${to}` })
            subscription.pending_plan_id = `plan.prelim.sek.month.${to}`
            return { ok: true, json: async () => ({ ok: true, outcome: 'verified', resolved: true }) }
          }
          if (url === '/api/billing/subscription') return { ok: true, json: async () => ({ ok: true, accessGranted: true, subscription }) }
          if (String(url).startsWith('/api/billing/quota')) return { ok: true, json: async () => ({ ok: true, quota: { remaining: 10 } }) }
          return { ok: true, json: async () => ({ ok: true, comparison }) }
        })
        vi.stubGlobal('fetch', request)
        render(<PlanComparison isAuthenticated />)
        fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${SCANS[to]} scans`) }))
        fireEvent.click(screen.getByRole('button', { name: `Continue with SEK ${to}` }))
        expect(screen.getByText(new RegExp(`${SCANS[to]} scans per 30 days, SEK ${to}`))).toBeTruthy()
        fireEvent.click(screen.getByRole('button', { name: 'Confirm plan change' }))
        expect((await screen.findAllByText('Your plan change is confirmed for the next billing period. Your current plan continues until then.')).length).toBeGreaterThan(0)
        expect(request.mock.calls.some(([url]) => url === '/api/billing/checkout' || url === '/api/billing/upgrade')).toBe(false)
        combinations += 1
        cleanup()
      }
    }
    expect(combinations).toBe(10)
  })

  it('never offers a new purchase when the subscription cannot be read', async () => {
    await changeAppLanguage('en')
    serve({ comparison: forSale('plan.prelim.sek.month.29'), subscription: paid(29), subscriptionStatus: 503 })
    render(<PlanComparison isAuthenticated />)
    await screen.findByRole('radio', { name: /^400 scans/ })
    expect(screen.getByText('Your subscription could not be loaded right now. Please try again in a moment.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Continue with|Upgrade now/ })).toBeNull()
  })
})

describe('database: purchase from a free trial', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
  const sql = readFileSync(join(root, 'supabase/migrations/20261227140000_billing_purchase_from_free_trial.sql'), 'utf8')

  it('lets only a running free trial through the active-period check, and ends it only on a verified paid insert', () => {
    expect(sql).toMatch(/and not \(s\.status = 'TRIALING' and s\.plan_id = 'plan\.trial\.30days'\)/)
    expect(sql).toMatch(/raise exception 'active_period_exists'/)
    expect(sql).toMatch(/before insert on billing\.subscriptions/)
    expect(sql).toMatch(/new\.status is distinct from 'ACTIVE'/)
    expect(sql).toMatch(/set status = 'CANCELED'/)
    expect(sql).not.toMatch(/\bdelete\s+from\b|\btruncate\b|drop\s+table/i)
    // The trial stays used: account_trials is not touched.
    expect(sql).not.toMatch(/(update|insert into|delete from)\s+billing\.account_trials/i)
  })
})
