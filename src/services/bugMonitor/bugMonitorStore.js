import { createSupabaseAdminClient } from '../../../api/_shared/supabaseServer.js'
import { classificationFor, sanitizeBugReport } from './bugMonitor.js'
import { MONITOR_UNAVAILABLE } from './monitorContract.js'

const ACTOR_KEY = /^(server|[a-f0-9]{16})$/

// Existing accept_report CHECK lists (migration 20261015130000). Extra JS types
// map here until a later approved migration extends the database.
const RPC_ERROR_TYPES = new Set([
  'ai-help', 'auth', 'chunkLoad', 'conflict', 'import', 'network',
  'permission', 'rateLimit', 'render', 'server', 'storage', 'timeout',
  'unknown', 'validation',
])
const RPC_FEATURES = new Set([
  'ai-coach', 'ai-help', 'app', 'auth', 'billing', 'body-scan',
  'camera', 'food-scan', 'other',
])

function forExistingRpc(report) {
  const errorType = RPC_ERROR_TYPES.has(report.errorType) ? report.errorType : 'unknown'
  const feature = RPC_FEATURES.has(report.feature) ? report.feature : 'other'
  const fingerprint = errorType === report.errorType
    ? report.fingerprint
    : `unknown-${String(report.errorType || 'group').replace(/[^A-Za-z0-9-]/g, '')}`.slice(0, 48)
  return { ...report, errorType, feature, fingerprint }
}
const GROUP_FIELDS = [
  'accuracyStatus',
  'affectedCount',
  'appVersion',
  'browser',
  'classification',
  'count',
  'errorType',
  'feature',
  'fingerprint',
  'latestAt',
  'os',
  'severity',
  'source',
  'status',
]

let storeOverride

function unavailable(code = 'STORE_UNAVAILABLE') {
  const error = new Error(code)
  error.code = code
  throw error
}

export function presentBugSummary(data) {
  const summary = typeof data === 'string' ? JSON.parse(data) : (data || {})
  const groups = Array.isArray(summary.groups) ? summary.groups : []
  return {
    acknowledgedCount: Number(summary.acknowledgedCount) || 0,
    affectedCount: Number(summary.affectedCount) || 0,
    groups: groups.map((group) => {
      const safe = {}
      GROUP_FIELDS.forEach((field) => {
        if (group?.[field] != null) safe[field] = group[field]
      })
      if (!safe.classification) safe.classification = classificationFor(safe)
      if (!safe.browser) safe.browser = MONITOR_UNAVAILABLE
      if (!safe.os) safe.os = MONITOR_UNAVAILABLE
      return safe
    }),
    newCount: Number(summary.newCount) || 0,
    recurringCount: Number(summary.recurringCount) || 0,
  }
}

export function createPostgresBugMonitorStore({ client } = {}) {
  if (!client || typeof client.schema !== 'function') unavailable()

  async function rpc(name, args) {
    const { data, error } = await client.schema('bug_monitor').rpc(name, args)
    if (error) unavailable()
    return data
  }

  return {
    durable: true,
    kind: 'supabase',
    async accept(input, context = {}) {
      const actorKey = String(context.actorKey || '')
      if (!ACTOR_KEY.test(actorKey)) return { code: 'INVALID_REPORT', ok: false }
      const sanitized = sanitizeBugReport(input, context)
      const report = forExistingRpc(sanitized.report)
      const data = await rpc('accept_report', {
        p_actor_key: actorKey,
        p_app_version: report.appVersion,
        p_error_type: report.errorType,
        p_feature: report.feature,
        p_fingerprint: report.fingerprint,
        p_occurred_at: report.occurredAt,
        p_release: report.environment.release,
        p_runtime: report.environment.runtime,
        p_severity: report.severity,
        p_source: report.source,
      })
      if (!data || typeof data !== 'object') return { code: 'INVALID_REPORT', ok: false }
      return {
        ...data,
        classification: sanitized.report.classification,
        fingerprint: data.fingerprint || report.fingerprint,
        severity: sanitized.report.severity,
      }
    },
    async acknowledge(fingerprint) {
      const data = await rpc('acknowledge_report', { p_fingerprint: fingerprint })
      return data === true
    },
    async summary() {
      return presentBugSummary(await rpc('summary', {}))
    },
  }
}

export function setBugMonitorStoreForTests(store = undefined) {
  storeOverride = store
}

export function resolveBugMonitorStore() {
  if (storeOverride !== undefined) return storeOverride
  if (import.meta.env?.VITEST) return null
  const client = createSupabaseAdminClient()
  if (!client) return null
  return createPostgresBugMonitorStore({ client })
}
