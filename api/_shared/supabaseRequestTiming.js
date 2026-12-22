// Diagnostic timing for Supabase HTTP calls made during one request.
// Logging only: it never changes a request, a response or any decision.
// Recorded per call: which Supabase service and table/function (no query
// string, so no ids), HTTP status, time to response headers, total time,
// and whether a new connection was opened. No keys, tokens, bodies or user
// data are read or logged.
import { AsyncLocalStorage } from 'node:async_hooks'
import diagnostics from 'node:diagnostics_channel'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'

const scope = new AsyncLocalStorage()
const pending = new WeakMap()
let subscribed = false
let connectionsOpened = 0

const round = (value) => (Number.isFinite(value) ? Math.round(value) : null)

// "/rest/v1/usage_events?event_id=eq.x" -> "rest/usage_events"
// "/rest/v1/rpc/reserve_quota" -> "rpc/reserve_quota", "/auth/v1/user" -> "auth/user"
export function describeSupabasePath(path = '') {
  const clean = String(path).split('?')[0]
  const match = /^\/(rest|auth|storage|functions)\/v\d+\/(.*)$/.exec(clean)
  if (!match) return 'other'
  const [, service, rest] = match
  const parts = rest.split('/').filter(Boolean)
  if (service === 'rest' && parts[0] === 'rpc') return `rpc/${(parts[1] || '').slice(0, 48)}`
  return `${service}/${(parts[0] || '').slice(0, 48)}`
}

function isSupabaseOrigin(origin) {
  return /\.supabase\.co(?::\d+)?$/i.test(String(origin || '').replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
}

function subscribeOnce() {
  if (subscribed) return
  subscribed = true
  diagnostics.subscribe('undici:client:connected', () => { connectionsOpened += 1 })
  diagnostics.subscribe('undici:request:create', ({ request }) => {
    const store = scope.getStore()
    if (!store || !request || !store.matchOrigin(request.origin)) return
    const entry = {
      at: round(performance.now() - store.startedAt),
      call: describeSupabasePath(request.path),
      connectionsBefore: connectionsOpened,
      method: String(request.method || '').slice(0, 8),
      startedAt: performance.now(),
    }
    pending.set(request, { entry, store })
  })
  diagnostics.subscribe('undici:request:headers', ({ request, response }) => {
    const item = pending.get(request)
    if (!item) return
    item.entry.headersMs = round(performance.now() - item.entry.startedAt)
    item.entry.status = Number(response?.statusCode) || null
    item.entry.newConnection = connectionsOpened > item.entry.connectionsBefore
  })
  const finish = (request, failed) => {
    const item = pending.get(request)
    if (!item) return
    pending.delete(request)
    const { entry, store } = item
    store.calls.push({
      at: entry.at,
      call: entry.call,
      method: entry.method,
      status: failed ? 'error' : entry.status,
      headersMs: entry.headersMs ?? null,
      totalMs: round(performance.now() - entry.startedAt),
      newConnection: entry.newConnection ?? null,
    })
  }
  diagnostics.subscribe('undici:request:trailers', ({ request }) => finish(request, false))
  diagnostics.subscribe('undici:request:error', ({ request }) => finish(request, true))
}

/** Time spent creating Supabase clients during the current request. */
export function noteSupabaseClientCreated(ms) {
  const store = scope.getStore()
  if (!store) return
  store.clientsCreated += 1
  store.clientCreateMs += ms
}

/** Mark a named point in the current request (offset from request start). */
export function markSupabaseTiming(name) {
  const store = scope.getStore()
  if (store) store.marks[name] = round(performance.now() - store.startedAt)
}

/** Runs `fn` while recording Supabase calls; `report` receives a safe summary. */
export async function withSupabaseRequestTiming(fn, report, { matchOrigin = isSupabaseOrigin } = {}) {
  let histogram = null
  try {
    subscribeOnce()
    histogram = monitorEventLoopDelay({ resolution: 10 })
    histogram.enable()
  } catch {
    histogram = null
  }
  const store = { matchOrigin, calls: [], clientCreateMs: 0, clientsCreated: 0, connectionsAtStart: connectionsOpened, marks: {}, startedAt: performance.now() }
  try {
    return await scope.run(store, fn)
  } finally {
    try {
      histogram?.disable()
      const calls = store.calls.sort((a, b) => a.at - b.at)
      const httpMs = calls.reduce((sum, call) => sum + (call.totalMs || 0), 0)
      report?.({
        calls,
        callCount: calls.length,
        httpTotalMs: httpMs,
        newConnections: connectionsOpened - store.connectionsAtStart,
        clientsCreated: store.clientsCreated,
        clientCreateMs: round(store.clientCreateMs),
        eventLoopDelayMaxMs: histogram ? round(histogram.max / 1e6) : null,
        eventLoopDelayMeanMs: histogram ? round(histogram.mean / 1e6) : null,
        marks: store.marks,
      })
    } catch {
      // Diagnostics must never affect the response.
    }
  }
}
