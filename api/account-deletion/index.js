import { aiRouteErrorCodes, sendSafeAiError, setNoStoreHeaders } from '../_shared/aiRouteErrors.js'
import { createSupabaseAdminClient } from '../_shared/supabaseServer.js'
import { verifySupabaseUser } from '../_shared/verifySupabaseUser.js'
import { deactivateSumUpInstrumentsForUser } from '../_shared/billing/sumupInstrumentDeactivation.js'

const accountPurgeRpc = 'purge_account_user_data'
const accountDeletionBarrierRpc = 'request_account_deletion'
const sumUpInstrumentStep = 'sumup_payment_instruments'

function parseBody(request) {
  if (typeof request.body === 'string') return JSON.parse(request.body || '{}')
  return request.body || {}
}

function normalizeMode(value) {
  return ['dry-run', 'cloud-data', 'account'].includes(value) ? value : 'dry-run'
}

function canDeleteAuthUser(env = process.env) {
  return env.ACCOUNT_DELETION_ENABLE_AUTH_DELETE === 'true'
}

async function deleteRowsForUser(client, userId, { deactivateInstruments = deactivateSumUpInstrumentsForUser, env = process.env } = {}) {
  if (!client?.rpc) {
    return [{
      area: 'account',
      errorCode: 'rpc_unavailable',
      ok: false,
      table: accountPurgeRpc,
    }]
  }

  try {
    const { error: barrierError } = await client.rpc(accountDeletionBarrierRpc, { p_user_id: userId })
    if (barrierError) {
      return [{ area: 'account', errorCode: barrierError.code || 'deletion_barrier_failed', ok: false, table: accountDeletionBarrierRpc }]
    }
    // Saved cards live at SumUp, not in our tables. Deactivate them before the
    // purge removes the subscription rows; on failure the barrier stays and no
    // data is purged, so the deletion can be retried safely.
    const instruments = await deactivateInstruments({ client, env, userId })
    if (!instruments?.ok) {
      return [{ area: 'billing', errorCode: instruments?.code || 'sumup_deactivate_failed', ok: false, table: sumUpInstrumentStep }]
    }
    const { error } = await client.rpc(accountPurgeRpc, { p_user_id: userId })
    return [{
      area: 'account',
      ok: !error,
      table: accountPurgeRpc,
      ...(error ? { errorCode: error.code || 'purge_failed' } : {}),
    }]
  } catch (error) {
    return [{
      area: 'account',
      errorCode: error?.code || 'purge_failed',
      ok: false,
      table: accountPurgeRpc,
    }]
  }
}

async function deleteAuthUser({ client, env = process.env, userId }) {
  if (!canDeleteAuthUser(env)) {
    return {
      blocked: true,
      ok: false,
      reason: 'auth_delete_disabled',
    }
  }

  if (!client?.auth?.admin?.deleteUser) {
    return {
      blocked: true,
      ok: false,
      reason: 'auth_admin_unavailable',
    }
  }

  const { error } = await client.auth.admin.deleteUser(userId)
  return {
    ok: !error,
    ...(error ? { errorCode: error.code || 'auth_delete_failed' } : {}),
  }
}

function summarizeDeletion({ authResult = null, mode, rowResults = [] }) {
  const failed = rowResults.filter((result) => !result.ok)
  const partialFailure = failed.length > 0

  return {
    authDeletion: authResult,
    mode,
    ok: !partialFailure && (mode !== 'account' || authResult?.ok === true),
    partialFailure,
    results: rowResults,
  }
}

export default async function handler(request, response) {
  const requestId = `del-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  setNoStoreHeaders(response)

  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.INVALID_REQUEST,
      requestId,
      safeMessage: 'Endast POST stöds.',
      status: 405,
    })
  }

  const auth = await verifySupabaseUser(request, { requestId, allowBlocked: true })
  if (!auth.authenticated) {
    return response.status(auth.status).json({
      error: auth.error,
      ok: false,
    })
  }

  let body
  try {
    body = parseBody(request)
  } catch {
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.INVALID_REQUEST,
      requestId,
      safeMessage: 'Ogiltig JSON i förfrågan.',
      status: 400,
    })
  }

  const mode = normalizeMode(body.mode)
  const client = createSupabaseAdminClient()
  const readiness = {
    accountPurgeRpc,
    authDeleteEnabled: canDeleteAuthUser(),
    mode,
    serviceRoleConfigured: Boolean(client),
  }

  if (mode === 'dry-run') {
    return response.status(200).json({
      ok: true,
      readiness,
      requestId,
    })
  }

  if (!client) {
    return sendSafeAiError(response, {
      code: aiRouteErrorCodes.AUTH_UNAVAILABLE,
      requestId,
      retryable: false,
      safeMessage: 'Kontoradering kräver serverkonfigurerad Supabase admin-åtkomst.',
      status: 503,
    })
  }

  const rowResults = await deleteRowsForUser(client, auth.user.id)
  if (rowResults.some((result) => !result.ok)) {
    return response.status(207).json({
      ok: false,
      requestId,
      summary: summarizeDeletion({ mode, rowResults }),
    })
  }

  const authResult = mode === 'account'
    ? await deleteAuthUser({ client, userId: auth.user.id })
    : null

  if (mode === 'account' && !authResult.ok) {
    return response.status(authResult.blocked ? 409 : 500).json({
      ok: false,
      requestId,
      summary: summarizeDeletion({ authResult, mode, rowResults }),
    })
  }

  return response.status(200).json({
    ok: true,
    requestId,
    summary: summarizeDeletion({ authResult, mode, rowResults }),
  })
}

export const accountDeletionRouteInternals = {
  accountDeletionBarrierRpc,
  accountPurgeRpc,
  sumUpInstrumentStep,
  canDeleteAuthUser,
  deleteAuthUser,
  deleteRowsForUser,
  normalizeMode,
  summarizeDeletion,
}
