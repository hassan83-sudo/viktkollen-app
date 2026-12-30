import { describe, expect, it } from 'vitest'
import { folderForCheckoutReturn } from './checkoutReturn.js'

describe('folder opened after the return from SumUp', () => {
  it('opens Subscriptions for a returned purchase and leaves every other folder unchanged', () => {
    expect(folderForCheckoutReturn('installningar', '?vk_checkout=chk_abc')).toBe('abonnemang')
    expect(folderForCheckoutReturn('installningar', '')).toBe('installningar')
    expect(folderForCheckoutReturn('installningar', '?vk_checkout=bad%20id!')).toBe('installningar')
    expect(folderForCheckoutReturn('abonnemang', '?vk_checkout=chk_abc')).toBe('abonnemang')
    expect(folderForCheckoutReturn('mat', '?vk_checkout=chk_abc')).toBe('mat')
    expect(folderForCheckoutReturn(null, '?vk_checkout=chk_abc')).toBe(null)
  })
})
