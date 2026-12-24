import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HOME_READY_MARK, noteHomeStartPart, resetStartTimingForTests } from './startTiming.js'

describe('start timing mark', () => {
  beforeEach(() => resetStartTimingForTests())

  it('marks once, only when both the dashboard and the pictures are shown', () => {
    const perf = { mark: vi.fn() }
    noteHomeStartPart('images', perf)
    expect(perf.mark).not.toHaveBeenCalled()
    noteHomeStartPart('dashboard', perf)
    noteHomeStartPart('dashboard', perf)
    expect(perf.mark).toHaveBeenCalledTimes(1)
    expect(perf.mark).toHaveBeenCalledWith(HOME_READY_MARK)
  })

  it('never throws when timing is unavailable', () => {
    expect(() => {
      noteHomeStartPart('images', { mark: () => { throw new Error('no') } })
      noteHomeStartPart('dashboard', { mark: () => { throw new Error('no') } })
    }).not.toThrow()
  })
})
