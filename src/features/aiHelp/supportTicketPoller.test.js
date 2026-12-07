/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestSupport } from './supportClient.js'
import {
  resetCustomerSupportPollerForTests,
  subscribeCustomerSupportTickets,
} from './supportTicketPoller.js'

vi.mock('./supportClient.js', () => ({ requestSupport: vi.fn() }))

describe('customer support ticket poller', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    requestSupport.mockResolvedValue({ ok: true, tickets: [{ id: 't1', thread: [] }] })
  })

  afterEach(() => {
    resetCustomerSupportPollerForTests()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('shares one GET between unread badge and ticket list subscribers', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = subscribeCustomerSupportTickets('acct-1', first)
    const stopSecond = subscribeCustomerSupportTickets('acct-1', second)
    await Promise.resolve()
    await Promise.resolve()
    expect(requestSupport).toHaveBeenCalledTimes(1)
    stopFirst()
    stopSecond()
  })

  it('pauses automatic refresh while the page is hidden', async () => {
    const listener = vi.fn()
    const stop = subscribeCustomerSupportTickets('acct-1', listener)
    await Promise.resolve()
    await Promise.resolve()
    expect(requestSupport).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(20000)
    expect(requestSupport).toHaveBeenCalledTimes(1)
    stop()
  })
})
