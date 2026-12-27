import { describe, expect, it, vi } from 'vitest'
import { createLegacyReminderPoll, fireLegacyReminders, isLegacyReminderDue } from './legacyNotificationPoll.js'

const reminders = [
  { enabled: true, key: 'weight', time: '08:00', title: 'Vikt' },
  { enabled: true, key: 'meal', time: '12:00', title: 'Måltid' },
  { enabled: false, key: 'water', time: '09:00', title: 'Vatten' },
]

function at(hours, minutes = 0, seconds = 0) {
  return new Date(2026, 11, 27, hours, minutes, seconds)
}

describe('legacyNotificationPoll', () => {
  it('fires a reminder at its scheduled minute', () => {
    const notify = vi.fn()
    const now = at(8, 0, 10)
    const result = fireLegacyReminders({
      reminders,
      now,
      sentLog: {},
      notify,
    })

    expect(notify.mock.calls.map((call) => call[0].key)).toEqual(['weight'])
    expect(result.changed).toBe(true)
    expect(result.sentLog[`${now.toLocaleDateString('sv-SE')}-weight`]).toBe(true)
  })

  it('catches up reminders that already passed today without firing twice', () => {
    const notify = vi.fn()
    const now = at(15, 30)
    const today = now.toLocaleDateString('sv-SE')
    const first = fireLegacyReminders({ reminders, now, sentLog: {}, notify })
    const second = fireLegacyReminders({ reminders, now, sentLog: first.sentLog, notify })

    expect(notify.mock.calls.map((call) => call[0].key)).toEqual(['weight', 'meal'])
    expect(second.changed).toBe(false)
    expect(first.sentLog[`${today}-weight`]).toBe(true)
    expect(first.sentLog[`${today}-meal`]).toBe(true)
  })

  it('skips disabled reminders and already logged ones', () => {
    expect(isLegacyReminderDue(reminders[2], { currentTime: '10:00', today: '2026-12-27', sentLog: {} })).toBe(false)
    expect(isLegacyReminderDue(reminders[0], {
      currentTime: '10:00',
      today: '2026-12-27',
      sentLog: { '2026-12-27-weight': true },
    })).toBe(false)
  })

  it('pauses the interval while the page is hidden and ticks on return', () => {
    const listeners = new Map()
    const documentRef = {
      visibilityState: 'visible',
      addEventListener: (name, fn) => listeners.set(name, fn),
      removeEventListener: (name) => listeners.delete(name),
    }
    const timers = []
    const onTick = vi.fn()
    const poll = createLegacyReminderPoll({
      documentRef,
      intervalMs: 30_000,
      onTick,
      setIntervalFn: (fn) => {
        timers.push(fn)
        return 1
      },
      clearIntervalFn: () => {
        timers.length = 0
      },
    })

    expect(onTick).toHaveBeenCalledTimes(1)

    documentRef.visibilityState = 'hidden'
    listeners.get('visibilitychange')()
    expect(timers).toHaveLength(0)

    timers[0]?.()
    expect(onTick).toHaveBeenCalledTimes(1)

    documentRef.visibilityState = 'visible'
    listeners.get('visibilitychange')()
    expect(onTick).toHaveBeenCalledTimes(2)
    expect(timers).toHaveLength(1)

    poll.stop()
    expect(listeners.size).toBe(0)
  })
})
