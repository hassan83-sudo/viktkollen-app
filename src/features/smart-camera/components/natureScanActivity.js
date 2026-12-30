// Whether a Nature scan analysis is running right now (30 Dec 2026). The scan
// stage reads it when the customer taps Back to Home, to ask before leaving.
// Only a flag in memory: no request, no storage.
let busy = false

export function setNatureScanBusy(value) {
  busy = Boolean(value)
}

export function isNatureScanBusy() {
  return busy
}
