/* @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SubscriptionCardPayment from './SubscriptionCardPayment.jsx'

vi.mock('../../services/supabaseClient.js', () => ({ supabase: null }))

const CHECKOUT = '11111111-2222-4333-8444-555555555555'

function setup(readStatus) {
  let respond
  const mountWidget = vi.fn((config) => {
    respond = config.onResponse
    return { unmount: vi.fn() }
  })
  const onDone = vi.fn()
  const view = render(<SubscriptionCardPayment checkoutId={CHECKOUT} mountWidget={mountWidget} onDone={onDone} readStatus={readStatus} wait={async () => {}} />)
  return { mountWidget, onDone, respond: (type) => act(async () => { respond(type) }), view }
}

describe('SubscriptionCardPayment (#236)', () => {
  afterEach(cleanup)

  it('activates only after the server confirms the payment', async () => {
    const readStatus = vi.fn()
      .mockResolvedValueOnce({ state: 'pending' })
      .mockResolvedValueOnce({ accessGranted: true, state: 'paid' })
    const { mountWidget, onDone, respond, view } = setup(readStatus)
    expect(mountWidget).toHaveBeenCalledTimes(1)
    await respond('success')
    expect(await screen.findByText('Prenumerationen är aktiverad.')).toBeTruthy()
    expect(onDone).toHaveBeenCalledTimes(1)
    view.rerender(<SubscriptionCardPayment checkoutId={CHECKOUT} mountWidget={mountWidget} onDone={() => {}} readStatus={readStatus} wait={async () => {}} />)
    expect(mountWidget).toHaveBeenCalledTimes(1)
  })

  it('does not trust the widget alone', async () => {
    const readStatus = vi.fn(async () => ({ accessGranted: false, state: 'failed' }))
    const { onDone, respond } = setup(readStatus)
    await respond('success')
    expect(await screen.findByText(/Betalningen är inte bekräftad ännu/)).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('shows a failed card payment', async () => {
    const { respond } = setup(vi.fn())
    await respond('fail')
    expect(screen.getByText('Betalningen genomfördes inte.')).toBeTruthy()
  })
})
