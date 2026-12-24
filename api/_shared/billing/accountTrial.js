import { createSupabaseAdminClient } from '../supabaseServer.js'
import { readDurableUserSubscription, toPublicSubscription } from './subscriptionRead.js'

const CONFLICTS = new Set(['trial_already_used', 'active_period_exists', 'checkout_in_progress', 'duplicate_open_subscription'])

export async function accountTrial({ userId, start = false, client = createSupabaseAdminClient() } = {}) {
  if (!userId) return { ok: false, status: 401, code: 'AUTH_REQUIRED' }
  if (!client) return { ok: false, status: 503, code: 'TRIAL_UNAVAILABLE' }
  try {
    if (start) {
      // Only the authenticated identity crosses this boundary. No client dates,
      // status, plan, quota, price, or payment fields are accepted.
      const { data, error } = await client.schema('billing').rpc('start_account_trial', { p_user_id: userId })
      if (error) {
        if (CONFLICTS.has(error.message)) return { ok: false, status: 409, code: error.message.toUpperCase() }
        if (error.message === 'email_password_required') return { ok: false, status: 403, code: 'EMAIL_PASSWORD_REQUIRED' }
        if (error.message === 'email_not_permanent') return { ok: false, status: 403, code: 'EMAIL_NOT_PERMANENT' }
        throw error
      }
      if (!data || data.status !== 'TRIALING' || data.plan_id !== 'plan.trial.30days') throw new Error('invalid_trial')
      return { ok: true, status: 200, subscription: toPublicSubscription(data) }
    }
    const { data, error } = await client.schema('billing').from('account_trials')
      .select('started_at, ends_at').eq('user_id', userId).maybeSingle()
    if (error) throw error
    const current = await readDurableUserSubscription(userId, client)
    if (current.unavailable) throw new Error('subscription_unavailable')
    // A trial already used with the same email identity (also from a deleted
    // account) or an address at a disposable email service. The start is
    // refused by the database either way; this only keeps the offer hidden.
    const [identityUsed, emailNotPermanent] = data ? [false, false] : await Promise.all([
      readTrialFlag(client, 'trial_identity_used', userId),
      readTrialFlag(client, 'trial_email_not_permanent', userId),
    ])
    const used = Boolean(data) || identityUsed
    return {
      ok: true,
      status: 200,
      trial: {
        eligible: !used && !emailNotPermanent && !['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED'].includes(current.subscription.status),
        used,
        ...(emailNotPermanent ? { emailNotPermanent: true } : {}),
        endsAt: data?.ends_at || null,
      },
    }
  } catch {
    return { ok: false, status: 503, code: 'TRIAL_UNAVAILABLE' }
  }
}

// Read-only flags from the trial abuse protection. If the database function is
// not there yet (code deployed before the migration), the flag reads as false
// and the database still decides when a trial is started.
async function readTrialFlag(client, fn, userId) {
  try {
    const result = await client.schema('billing').rpc(fn, { p_user_id: userId })
    return result?.error ? false : result?.data === true
  } catch {
    return false
  }
}
