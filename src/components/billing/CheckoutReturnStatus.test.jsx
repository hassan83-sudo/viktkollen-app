/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CheckoutReturnStatus from './CheckoutReturnStatus.jsx'
import { readReturnedCheckoutId } from '../../services/billing/checkoutReturn.js'
import { changeAppLanguage } from '../../i18n/index.js'

afterEach(async () => {
  cleanup()
  vi.useRealTimers()
  await changeAppLanguage('en')
})

describe('Betalningsstatus efter SumUp', () => {
  it('väntar på bekräftelse och visar sedan lyckad betalning med slutdatum', async () => {
    await changeAppLanguage('en')
    vi.useFakeTimers()
    const results = [{ state: 'pending' }, { state: 'paid', currentPeriodEnd: '2026-11-25T10:00:00.000Z' }]
    const onPaid = vi.fn()
    const writeText = vi.fn()
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<CheckoutReturnStatus checkoutId="chk_1" fetchImpl={async () => results.shift()} onPaid={onPaid} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('status').textContent).toContain('Waiting for confirmation')
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByRole('status').textContent).toContain('Payment confirmed.')
    expect(screen.getByText(/chk_1/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy purchase number' })).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy purchase number' })) })
    expect(writeText).toHaveBeenCalledWith('chk_1')
    expect(onPaid).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['failed', 'The payment failed'],
    ['cancelled', 'The purchase was not completed'],
    ['review', 'reviewed manually'],
    ['unknown', 'could not be retrieved'],
  ])('visar %s tydligt och ger ingen bekräftelse', async (state, text) => {
    await changeAppLanguage('en')
    const onPaid = vi.fn()
    render(<CheckoutReturnStatus checkoutId="chk_1" fetchImpl={async () => ({ state })} onPaid={onPaid} />)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(screen.getByRole('status').textContent).toContain(text)
    expect(screen.queryByRole('button', { name: 'Copy purchase number' })).toBeNull()
    expect(onPaid).not.toHaveBeenCalled()
  })

  it('kontrollerar en lyckad betalning en gång även när föräldern skickar ny onPaid vid varje rendering', async () => {
    await changeAppLanguage('en')
    let calls = 0
    const fetchImpl = async () => {
      calls += 1
      return { state: 'paid', currentPeriodEnd: '2026-11-25T10:00:00.000Z' }
    }
    let reloads = 0
    function Parent() {
      const [, setReloadKey] = useState(0)
      return (
        <CheckoutReturnStatus
          checkoutId="chk_loop"
          fetchImpl={fetchImpl}
          onPaid={() => { reloads += 1; setReloadKey((value) => value + 1) }}
        />
      )
    }
    render(<Parent />)
    for (let i = 0; i < 5; i += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    }
    expect(screen.getByRole('status').textContent).toContain('Payment confirmed.')
    expect(calls).toBe(1)
    expect(reloads).toBe(1)
  })

  it('läser bara ett giltigt köp-id från adressen', () => {
    expect(readReturnedCheckoutId('?vk_checkout=chk_abc123')).toBe('chk_abc123')
    expect(readReturnedCheckoutId('?vk_checkout=<script>')).toBe('')
    expect(readReturnedCheckoutId('')).toBe('')
  })
})
