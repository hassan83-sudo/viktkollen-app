import { createSupabaseAdminClient } from '../supabaseServer.js'
import { isUnlimitedScanAccount } from './scanOwnerAccounts.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FLAG = 'viktkollen_account_blocked'
const fail = (status, code) => ({ status, body: { ok: false, error: { code } } })

// Caller must have passed requireBillingAdmin. The action never changes billing
// or deletes the user, and only service-role Auth can update app_metadata.
export async function accountAccessAdmin({ actorId, targetId, blocked, client = createSupabaseAdminClient() }) {
  if (!UUID.test(targetId) || String(actorId).toLowerCase() === targetId.toLowerCase()) return fail(400, 'INVALID_ACCOUNT')
  if (blocked !== undefined && typeof blocked !== 'boolean') return fail(400, 'INVALID_ACCOUNT')
  if (!client) return fail(503, 'ACCOUNT_ACCESS_UNAVAILABLE')
  try {
    const { data, error } = await client.auth.admin.getUserById(targetId)
    if (error || !data?.user || data.user.id.toLowerCase() !== targetId.toLowerCase()) {
      return fail(error?.status === 404 ? 404 : 503, 'ACCOUNT_LOOKUP_FAILED')
    }
    let user = data.user
    // Do not permit blocking the owner or any other billing administrator.
    const role = await client.schema('billing').rpc('has_billing_admin', { p_user_id: user.id })
    if (role.error || typeof role.data !== 'boolean') return fail(503, 'ACCOUNT_ACCESS_UNAVAILABLE')
    if (role.data || isUnlimitedScanAccount({ id: user.id, email: user.email, emailConfirmed: !!user.email_confirmed_at })) {
      return fail(403, 'PROTECTED_ACCOUNT')
    }
    if (blocked !== undefined && (user.app_metadata?.[FLAG] === true) !== blocked) {
      const updated = await client.auth.admin.updateUserById(user.id, { app_metadata: { [FLAG]: blocked } })
      if (updated.error || updated.data?.user?.app_metadata?.[FLAG] !== blocked) return fail(503, 'ACCOUNT_ACCESS_UNAVAILABLE')
      user = updated.data.user
    }
    return { status: 200, body: { ok: true, account: { id: user.id, email: user.email || '', blocked: user.app_metadata?.[FLAG] === true } } }
  } catch {
    return fail(503, 'ACCOUNT_ACCESS_UNAVAILABLE')
  }
}
