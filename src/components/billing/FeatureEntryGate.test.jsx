/* @vitest-environment jsdom */
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FeatureEntryGate from './FeatureEntryGate.jsx'
import { registerFeatureEntry, resetFeatureEntries } from '../../services/featureEntry/featureEntry.js'

const access = vi.hoisted(() => ({ state: 'checking', ensure: () => {} }))

vi.mock('../../services/featureAccess/useFeatureAccess.js', () => ({
  useFeatureAccess: () => access,
}))
vi.mock('./TrialOffer.jsx', () => ({ default: () => <p>trial</p> }))

afterEach(() => {
  cleanup()
  resetFeatureEntries()
  access.state = 'checking'
})

describe('FeatureEntryGate', () => {
  it('shows one access wait, then the surface once access and the chunk are ready', async () => {
    registerFeatureEntry('mealCalendar', {
      load: async () => ({ default: true }),
      loadAccess: async () => ({ state: 'allowed', expiresAt: Date.now() + 60_000 }),
    })
    const view = render(
      <FeatureEntryGate entryId="mealCalendar" feature="mealCalendar">
        <p>kalender</p>
      </FeatureEntryGate>,
    )
    expect(view.getByRole('status').textContent).toBe('Kontrollerar ditt abonnemang…')
    expect(view.queryByText('Laddar måltidscenter…')).toBeNull()
    expect(view.queryByText('Laddar kostvy…')).toBeNull()
    expect(view.queryByText('kalender')).toBeNull()
    await waitFor(() => expect(view.queryByText('kalender')).toBeNull())
    access.state = 'allowed'
    view.rerender(
      <FeatureEntryGate entryId="mealCalendar" feature="mealCalendar">
        <p>kalender</p>
      </FeatureEntryGate>,
    )
    await waitFor(() => expect(view.getByText('kalender')).toBeTruthy())
    expect(view.queryByRole('status')).toBeNull()
  })

  it('keeps the paywall when the server has not granted access', () => {
    access.state = 'locked'
    registerFeatureEntry('mealCalendar', {
      load: async () => ({ default: true }),
      loadAccess: async () => 'locked',
    })
    const view = render(
      <FeatureEntryGate entryId="mealCalendar" feature="mealCalendar">
        <p>kalender</p>
      </FeatureEntryGate>,
    )
    expect(view.queryByText('kalender')).toBeNull()
    expect(view.getByRole('status').textContent).toMatch(/12 kr/)
    expect(view.getByText('trial')).toBeTruthy()
  })
})
