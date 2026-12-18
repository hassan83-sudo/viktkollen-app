let generation = 0
let userScope = ''
let abortController = null

function createAbortController() {
  return typeof AbortController === 'undefined' ? null : new AbortController()
}

export function getAccountGeneration() {
  return generation
}

export function getAccountScope() {
  return userScope
}

export function getAccountAbortSignal() {
  return abortController?.signal
}

export function isCurrentAccountScope(scope) {
  return Boolean(scope) && scope === userScope
}

export function beginAccountScope(nextUserScope = '') {
  const scope = String(nextUserScope || '')
  if (scope === userScope && abortController) return generation

  userScope = scope
  generation += 1
  abortController?.abort()
  abortController = createAbortController()
  return generation
}

export function resetAccountSessionForTests() {
  generation = 0
  userScope = ''
  abortController?.abort()
  abortController = null
}
