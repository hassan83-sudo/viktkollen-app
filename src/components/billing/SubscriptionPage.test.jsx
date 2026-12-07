/* @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SubscriptionPage from './SubscriptionPage.jsx'
import { renewsAutomatically } from '../../services/billing/subscriptionPageModel.js'

vi.mock('./PlanComparison.jsx', () => ({ default: ({ renews }) => <p>renews:{String(renews)}</p> }))
vi.mock('../../services/supabaseClient.js', () => ({ supabase: { auth: { getSession: vi.fn() } } }))

const CANCEL = 'Du kan fortsätta använda alla funktioner som ingår i ditt abonnemang fram till slutet av den betalda perioden. Ingen ytterligare debitering sker.'

describe('SubscriptionPage (#236)', () => {
  afterEach(cleanup)

  it('shows the cancellation only for an auto-renewing subscription, with the exact text', async () => {
    const readOverview = vi.fn(async () => ({ history: [], historyAvailable: true, nextCharge: { amountMinor: 1200, at: '2027-01-06T00:00:00Z', priceText: '12 kr/mån' } }))
    render(<SubscriptionPage isAuthenticated readOverview={readOverview} />)
    expect(await screen.findByText(CANCEL)).toBeTruthy()
    expect(screen.getByText('renews:true')).toBeTruthy()
    expect(screen.queryByText(/Ingen bindningstid/)).toBeNull()
    expect(readOverview).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['free', { history: [], historyAvailable: true, nextCharge: null }],
    ['one-time without renewal', { history: [{ kind: 'purchase' }], historyAvailable: true, nextCharge: null }],
    ['unavailable overview', null],
  ])('hides the cancellation for %s', async (_label, overview) => {
    const readOverview = vi.fn(async () => overview)
    render(<SubscriptionPage isAuthenticated readOverview={readOverview} />)
    await waitFor(() => expect(readOverview).toHaveBeenCalled())
    await screen.findByText('renews:false')
    expect(screen.queryByText(CANCEL)).toBeNull()
    expect(screen.queryByRole('button', { name: /Avsluta/ })).toBeNull()
  })

  it('derives auto-renewal from the next charge only', () => {
    expect(renewsAutomatically(null)).toBe(false)
    expect(renewsAutomatically({ nextCharge: null })).toBe(false)
    expect(renewsAutomatically({ nextCharge: { amountMinor: 1200 } })).toBe(true)
  })
})
