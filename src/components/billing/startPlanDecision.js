// Home is unmounted when the customer opens another tab. Without memory the
// start gate showed "Loading subscription…" on an empty page on every return and
// then the content jumped in. The last answer for the same signed-in account is
// shown at once while the gate asks the server again on every mount.
// Display only: every scan and paid feature is still checked by the server on
// each request. Kept in memory for the open app only, never stored.
const lastDecision = { userId: '', state: '' }

export function rememberStartPlanDecision(userId, state) {
  if (!userId || !state || state === 'checking') return
  lastDecision.userId = userId
  lastDecision.state = state
}

export function lastStartPlanDecision(userId) {
  if (!userId || lastDecision.userId !== userId) return ''
  return lastDecision.state
}

export function resetStartPlanDecisionForTests() {
  lastDecision.userId = ''
  lastDecision.state = ''
}
