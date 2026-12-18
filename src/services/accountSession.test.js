import { describe, expect, it } from 'vitest'
import {
  beginAccountScope,
  getAccountAbortSignal,
  getAccountGeneration,
  isCurrentAccountScope,
  resetAccountSessionForTests,
} from './accountSession.js'

describe('account session isolation', () => {
  it('aborts the previous account signal when the signed-in user changes', () => {
    resetAccountSessionForTests()
    const first = beginAccountScope('user-a')
    const signal = getAccountAbortSignal()
    expect(getAccountGeneration()).toBe(first)
    expect(isCurrentAccountScope('user-a')).toBe(true)
    beginAccountScope('user-b')
    expect(signal?.aborted).toBe(true)
    expect(isCurrentAccountScope('user-a')).toBe(false)
    expect(isCurrentAccountScope('user-b')).toBe(true)
    resetAccountSessionForTests()
  })
})
