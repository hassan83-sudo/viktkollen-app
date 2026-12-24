import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HOME_READY_MARK, noteHomeStartPart, resetStartTimingForTests } from './startTiming.js'

describe('start timing mark', () => {
  beforeEach(() => resetStartTimingForTests())

  it('marks once, only when both the dashboard and the pictures are shown', () => {
    const perf = { mark: vi.fn() }
    const frame = (callback) => callback()
    noteHomeStartPart('images', perf, frame)
    expect(perf.mark).not.toHaveBeenCalled()
    noteHomeStartPart('dashboard', perf, frame)
    noteHomeStartPart('dashboard', perf, frame)
    expect(perf.mark).toHaveBeenCalledTimes(1)
    expect(perf.mark).toHaveBeenCalledWith(HOME_READY_MARK)
  })

  it('never throws when timing is unavailable', () => {
    expect(() => {
      noteHomeStartPart('images', { mark: () => { throw new Error('no') } }, null)
      noteHomeStartPart('dashboard', { mark: () => { throw new Error('no') } }, null)
    }).not.toThrow()
  })
})
