/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PlanUsagePanel from './PlanUsagePanel.jsx'
import PurchaseSuccessCard from './PurchaseSuccessCard.jsx'
import { currentPlanFacts, formatPlanMoney } from './currentPlanFacts.js'
import { resetSubscriptionPageCacheForTests } from './subscriptionPageCache.js'
import { changeAppLanguage } from '../../i18n/index.js'
import { firstSumUpRenewalAtOrAfter } from '../../services/billing/paidPeriod.js'
import { announcePurchaseConfirmed, onPurchaseConfirmed, resetPurchaseConfirmationForTests } from '../../services/billing/purchaseConfirmation.js'

const confirmScheduleCancel = vi.fn()
vi.mock('../../features/aiHelp/aiHelpClient.js', () => ({
  confirmScheduleCancel: (...args) => confirmScheduleCancel(...args),
}))
vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer t', userScope: 'user-1' }),
}))
vi.mock('../../services/supabaseClient.js', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'user-1' } } } }) } },
}))

const PLAN = 'plan.prelim.sek.month.12'
const usage = {
  plan: { id: PLAN, name: '12 kr', priceText: '12 kr/mån' },
  period: { end: '2027-01-29T10:00:00.000Z' },
  access: { end: '2027-01-29T10:00:00.000Z' },
  quotas: [{ key: 'food_scan', limit: 150, remaining: 150, used: 0 }],
  purchases: [
    { checkout_id: 'chk_example8b62c4f349c0a736b4275a1f0d9e8c7b6a5f4e3d2c1b0a9', purchased_at: '2026-12-30T16:00:00.000Z' },
    { checkout_id: 'chk_older1', purchased_at: '2026-11-30T16:00:00.000Z' },
  ],
}
const recurring = { plan_id: PLAN, status: 'ACTIVE', cancel_at_period_end: false, current_period_start: '2026-12-30T10:00:00.000Z', current_period_end: '2027-01-29T10:00:00.000Z', access_until: '2027-01-30T05:15:00.000Z', pending_plan_id: null }
const ending = { ...recurring, cancel_at_period_end: true, access_until: '2027-01-29T10:00:00.000Z' }

function serve(subscription) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).endsWith('/usage')) return { ok: true, json: async () => ({ ok: true, snapshot: usage }) }
    return { ok: true, json: async () => ({ ok: true, accessGranted: true, subscription }) }
  }))
}

beforeEach(async () => {
  resetSubscriptionPageCacheForTests()
  resetPurchaseConfirmationForTests()
  confirmScheduleCancel.mockReset()
  await changeAppLanguage('en')
})
afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  await changeAppLanguage('sv')
})

describe('Current plan facts', () => {
  it('takes next payment from the renewal job rule and the scheduled plan, and guesses nothing else', () => {
    const facts = currentPlanFacts(recurring)
    expect(facts.renewal).toBe('on')
    expect(facts.nextPaymentAt).toBe(new Date(firstSumUpRenewalAtOrAfter(recurring.current_period_end)).toISOString())
    expect(facts.nextPaymentMinor).toBe(1200)
    expect(currentPlanFacts({ ...recurring, pending_plan_id: 'plan.prelim.sek.month.19' }).nextPaymentMinor).toBe(1900)
    expect(currentPlanFacts(ending)).toMatchObject({ renewal: 'ends', nextPaymentAt: null, nextPaymentMinor: null, accessUntil: ending.current_period_end })
    // ACTIVE without a verified renewal and without an end: no renewal claim, no date guessed.
    expect(currentPlanFacts({ ...recurring, access_until: recurring.current_period_end })).toMatchObject({ renewal: 'unknown', nextPaymentAt: null })
    expect(currentPlanFacts({ plan_id: 'plan.trial.30days', status: 'TRIALING' }).paid).toBe(false)
    expect(currentPlanFacts({ plan_id: 'plan.free', status: 'NONE' }).paid).toBe(false)
    expect(formatPlanMoney(1200, 'en')).toBe('SEK 12')
    expect(formatPlanMoney(1200, 'sv')).toBe('12 kr')
  })
})

describe('Current plan card', () => {
  it('shows an active automatic renewal with next payment, scans and one purchase number', async () => {
    serve(recurring)
    const { container } = render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    expect(await screen.findByText('Automatic renewal is on')).toBeTruthy()
    expect(screen.getByText('Current plan')).toBeTruthy()
    expect(screen.getByText('Active')).toBeTruthy()
    expect(screen.getByText('SEK 12')).toBeTruthy()
    expect(screen.getByText('every 30 days')).toBeTruthy()
    expect(screen.getByText('Next payment')).toBeTruthy()
    expect(screen.getByText('January 30, 2027 · SEK 12')).toBeTruthy()
    expect(screen.getByText('150 remaining')).toBeTruthy()
    expect(screen.getByText('0 of 150 used')).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Turn off auto-renewal' })).toBeTruthy()
    expect(screen.getByText('Keep access until the end of your paid period.')).toBeTruthy()
    // One purchase in full, the earlier one under a closed Earlier purchases.
    expect(screen.getAllByText('Purchase number')).toHaveLength(2)
    expect(container.querySelector('.plan-card-purchases > .purchase-number .purchase-number-value').textContent).toBe(usage.purchases[0].checkout_id)
    expect(container.querySelector('details.plan-card-earlier').open).toBe(false)
    expect(screen.getByText('Earlier purchases (1)')).toBeTruthy()
    expect(container.textContent).not.toMatch(/Your plan expires|Cancel subscription/)
  })

  it('copies the whole exact purchase number and says Copied', async () => {
    serve(recurring)
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    await screen.findByText('Automatic renewal is on')
    const [copy] = screen.getAllByRole('button', { name: 'Copy purchase number' })
    expect(copy.textContent).toBe('Copy')
    await act(async () => { fireEvent.click(copy) })
    expect(writeText).toHaveBeenCalledWith(usage.purchases[0].checkout_id)
    expect(screen.getAllByRole('button', { name: 'Copied' })).toHaveLength(1)
  })

  it('shows no automatic renewal, the access end and no turn-off button when the plan ends at the period end', async () => {
    serve(ending)
    const { container } = render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    expect(await screen.findByText('No automatic renewal')).toBeTruthy()
    expect(screen.getByText('for 30 days')).toBeTruthy()
    expect(screen.getByText('Access until')).toBeTruthy()
    expect(screen.getByText('January 29, 2027')).toBeTruthy()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByRole('button', { name: 'Turn off auto-renewal' })).toBeNull()
    expect(container.textContent).not.toContain('Automatic renewal is on')
    expect(container.textContent).not.toContain('Next payment')
  })

  it('names a one-time purchase from the server, with no automatic renewal and the access end', async () => {
    serve({ ...ending, renewal: 'none' })
    const { container } = render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    expect(await screen.findByText('One-time payment')).toBeTruthy()
    expect(screen.getByText('No automatic renewal')).toBeTruthy()
    expect(screen.getByText('for 30 days')).toBeTruthy()
    expect(screen.getByText('January 29, 2027')).toBeTruthy()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByRole('button', { name: 'Turn off auto-renewal' })).toBeNull()
    expect(container.textContent).not.toContain('Automatic renewal is off')
  })

  it('says automatic renewal is off after the customer turned it off, with the access end and no second button', async () => {
    serve({ ...ending, renewal: 'off' })
    const { container } = render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    expect(await screen.findByText('Automatic renewal is off')).toBeTruthy()
    expect(screen.getByText('Access until')).toBeTruthy()
    expect(screen.getByText('January 29, 2027')).toBeTruthy()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByRole('button', { name: 'Turn off auto-renewal' })).toBeNull()
    expect(container.textContent).not.toContain('One-time payment')
  })

  it('never trusts a renewal field that contradicts the end of the plan', () => {
    expect(currentPlanFacts({ ...ending, renewal: 'on' }).renewal).toBe('ends')
    expect(currentPlanFacts({ ...recurring, renewal: 'none' }).renewal).toBe('on')
    expect(currentPlanFacts({ ...recurring, renewal: 'on' }).renewal).toBe('on')
  })

  it('turns off auto-renewal with the existing cancellation and confirmation, and shows the server result', async () => {
    serve(recurring)
    confirmScheduleCancel.mockResolvedValue({ ok: true, resolved: true, outcome: 'verified' })
    render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off auto-renewal' }))
    expect(screen.getByText('Do you want to end your subscription at the end of the billing period?')).toBeTruthy()
    expect(screen.getByText(/until the end of the paid period. No further charges will be made./)).toBeTruthy()
    expect(confirmScheduleCancel).not.toHaveBeenCalled()
    serve(ending)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' })) })
    expect(confirmScheduleCancel).toHaveBeenCalledWith('user-1')
    expect(await screen.findByText(/Your cancellation is confirmed/)).toBeTruthy()
    expect(await screen.findByText('No automatic renewal')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Turn off auto-renewal' })).toBeNull()
  })

  it('keeps the existing error when the server does not verify the change', async () => {
    serve(recurring)
    confirmScheduleCancel.mockResolvedValue({ ok: true, resolved: false })
    render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off auto-renewal' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' })) })
    expect(await screen.findByText('The cancellation could not be confirmed. No cancellation has been verified.')).toBeTruthy()
  })
})

describe('Purchase confirmation on Home', () => {
  const details = (subscription) => async () => ({ facts: currentPlanFacts(subscription), scans: 150 })

  it('shows plan, price, scans and automatic renewal from the server, with the two buttons', async () => {
    const start = vi.fn()
    const view = vi.fn()
    render(<PurchaseSuccessCard onStartScanning={start} onViewSubscription={view} readDetailsImpl={details(recurring)} />)
    expect(screen.getByRole('heading', { name: 'Payment successful!' })).toBeTruthy()
    expect(screen.getByText('Your subscription is now active.')).toBeTruthy()
    expect(await screen.findByText('150 scans / 30 days')).toBeTruthy()
    expect(screen.getByText('SEK 12')).toBeTruthy()
    expect(screen.getByText('Auto-renewal')).toBeTruthy()
    expect(screen.getByText('On')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start scanning' }))
    fireEvent.click(screen.getByRole('button', { name: 'View subscription' }))
    expect(start).toHaveBeenCalledTimes(1)
    expect(view).toHaveBeenCalledTimes(1)
  })

  it('names a one-time payment, and leaves out rows the server did not give', async () => {
    render(<PurchaseSuccessCard onStartScanning={() => {}} onViewSubscription={() => {}} readDetailsImpl={details(ending)} />)
    expect(await screen.findByText('One-time payment')).toBeTruthy()
    expect(screen.getByText('Payment type')).toBeTruthy()
    cleanup()
    const { container } = render(<PurchaseSuccessCard onStartScanning={() => {}} onViewSubscription={() => {}} readDetailsImpl={async () => ({ facts: null, scans: null })} />)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(container.querySelectorAll('.purchase-success-facts > div')).toHaveLength(0)
  })

  it('separates the plan, carried-over scans and the total when an upgrade carried scans over', async () => {
    const upgraded = { ...ending, plan_id: 'plan.prelim.sek.month.29' }
    render(<PurchaseSuccessCard onStartScanning={() => {}} onViewSubscription={() => {}} readDetailsImpl={async () => ({ facts: currentPlanFacts(upgraded), scans: 650 })} />)
    expect(await screen.findByText('400 scans / 30 days')).toBeTruthy()
    expect(screen.getByText('Carried-over scans')).toBeTruthy()
    expect(screen.getByText('250')).toBeTruthy()
    expect(screen.getByText('Total available scans')).toBeTruthy()
    expect(screen.getByText('650')).toBeTruthy()
  })

  it('shows no carried-over or total rows when nothing was carried over', async () => {
    render(<PurchaseSuccessCard onStartScanning={() => {}} onViewSubscription={() => {}} readDetailsImpl={details(recurring)} />)
    expect(await screen.findByText('150 scans / 30 days')).toBeTruthy()
    expect(screen.queryByText('Carried-over scans')).toBeNull()
    expect(screen.queryByText('Total available scans')).toBeNull()
  })

  it('announces a verified purchase once, so the card does not come back', () => {
    const seen = []
    const stop = onPurchaseConfirmed((detail) => seen.push(detail.checkoutId))
    expect(announcePurchaseConfirmed('chk_1')).toBe(true)
    expect(announcePurchaseConfirmed('chk_1')).toBe(false)
    expect(announcePurchaseConfirmed('')).toBe(false)
    stop()
    expect(seen).toEqual(['chk_1'])
  })
})

describe('Subscription answer shared with the plan list', () => {
  it('waits for the subscription before showing a paid card, so its lines do not change', async () => {
    let release
    vi.stubGlobal('fetch', vi.fn((url) => {
      if (String(url).endsWith('/usage')) return Promise.resolve({ ok: true, json: async () => ({ ok: true, snapshot: usage }) })
      return new Promise((resolve) => { release = () => resolve({ ok: true, json: async () => ({ ok: true, accessGranted: true, subscription: recurring }) }) })
    }))
    render(<PlanUsagePanel isAuthenticated userId="user-1" />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText('SEK 12')).toBeNull()
    await act(async () => { release() })
    await waitFor(() => expect(screen.getByText('Automatic renewal is on')).toBeTruthy())
  })
})
