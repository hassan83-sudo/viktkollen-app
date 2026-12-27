/* @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest'
import { rememberPendingCheckout, takePendingCheckout } from './checkoutReturn.js'

afterEach(() => window.localStorage.clear())

describe('purchase started in the installed app', () => {
  it('keeps only a valid purchase id, hands it out once, and forgets it after an hour', () => {
    rememberPendingCheckout('chk_123', 1000)
    expect(takePendingCheckout(2000)).toBe('chk_123')
    expect(takePendingCheckout(2000)).toBe('')
    rememberPendingCheckout('chk_old', 0)
    expect(takePendingCheckout(60 * 60 * 1000)).toBe('')
    rememberPendingCheckout('not valid id with spaces', 0)
    expect(takePendingCheckout(1)).toBe('')
  })
})
