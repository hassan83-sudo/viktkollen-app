function reminderLogKey(today, key) {
  return `${today}-${key}`
}

export function isLegacyReminderDue(reminder, { currentTime, today, sentLog }) {
  if (!reminder?.enabled || !reminder.time || !reminder.key) return false
  if (sentLog?.[reminderLogKey(today, reminder.key)]) return false
  return reminder.time <= currentTime
}

export function fireLegacyReminders({ reminders = [], now, sentLog = {}, notify }) {
  const currentTime = now.toTimeString().slice(0, 5)
  const today = now.toLocaleDateString('sv-SE')
  const nextLog = { ...sentLog }
  let changed = false

  for (const reminder of reminders) {
    if (!isLegacyReminderDue(reminder, { currentTime, today, sentLog: nextLog })) continue
    notify?.(reminder)
    nextLog[reminderLogKey(today, reminder.key)] = true
    changed = true
  }

  return { sentLog: nextLog, changed }
}

export function createLegacyReminderPoll({
  documentRef = typeof document !== 'undefined' ? document : undefined,
  setIntervalFn = (fn, ms) => window.setInterval(fn, ms),
  clearIntervalFn = (id) => window.clearInterval(id),
  intervalMs = 30000,
  onTick,
} = {}) {
  let intervalId = null

  function stop() {
    if (intervalId !== null) clearIntervalFn(intervalId)
    intervalId = null
  }

  function pageIsHidden() {
    return documentRef?.visibilityState === 'hidden'
  }

  function start() {
    stop()
    if (pageIsHidden()) return
    onTick?.()
    intervalId = setIntervalFn(() => {
      if (pageIsHidden()) return
      onTick?.()
    }, intervalMs)
  }

  function handleVisibilityChange() {
    if (pageIsHidden()) stop()
    else start()
  }

  documentRef?.addEventListener?.('visibilitychange', handleVisibilityChange)
  start()

  return {
    stop() {
      documentRef?.removeEventListener?.('visibilitychange', handleVisibilityChange)
      stop()
    },
  }
}
