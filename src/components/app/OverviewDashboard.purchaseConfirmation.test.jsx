/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeAppLanguage } from '../../i18n/index.js'
import OverviewDashboard from './OverviewDashboard.jsx'

vi.mock('../../services/supabaseClient.js', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}))

function renderHome(overrides = {}) {
  return render(
    <OverviewDashboard
      adaptiveCoachFeedback={{}}
      checkIn={{}}
      foods={[]}
      goalsHabits={{}}
      healthSnapshot={{ date: '2026-12-30', weight: { dailyWeights: [] } }}
      meals={[]}
      nutritionGoals={{}}
      profile={{}}
      reminderState={{ reminders: [] }}
      selectedDate="2026-12-30"
      syncStatus={{}}
      weights={[]}
      {...overrides}
    />,
  )
}

beforeEach(async () => { await changeAppLanguage('en') })
afterEach(async () => {
  cleanup()
  await changeAppLanguage('sv')
})

describe('purchase confirmation on Home', () => {
  it('shows the card above the unchanged Scan card only when a verified purchase is passed in', async () => {
    const done = vi.fn()
    const view = vi.fn()
    const { container } = renderHome({ purchaseConfirmation: { checkoutId: 'chk_1' }, onPurchaseConfirmationDone: done, onViewSubscription: view })
    expect(await screen.findByRole('heading', { name: 'Payment successful!' })).toBeTruthy()
    const section = container.querySelector('.overview-home-section')
    expect(section.firstElementChild.className).toBe('purchase-success-card')
    expect(section.querySelector('.discover-card')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'View subscription' }))
    expect(done).toHaveBeenCalledTimes(1)
    expect(view).toHaveBeenCalledTimes(1)
  })

  it('shows Home exactly as before without a confirmation', async () => {
    const { container } = renderHome()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(container.querySelector('.purchase-success-card')).toBeNull()
    expect(container.querySelector('.overview-home-section').firstElementChild.className).toBe('discover-card')
  })
})
