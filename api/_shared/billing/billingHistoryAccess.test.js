import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { readBillingOverview } from './billingOverviewRead.js'

const here = dirname(fileURLToPath(import.meta.url))
const migration = readFileSync(join(here, '../../../supabase/migrations/20261207090000_billing_read_billing_history.sql'), 'utf8')
const route = readFileSync(join(here, '../../billing/user/index.js'), 'utf8')

function code(text) {
  return text.replace(/--[^\n]*/g, '')
}

describe('#236 billing history: only the signed-in owner, only through the server', () => {
  it('grants execute to service_role alone and refuses other JWT roles', () => {
    const sql = code(migration)
    expect(sql).toMatch(/security definer/)
    expect(sql).toMatch(/set search_path to 'pg_catalog', 'pg_temp'/)
    expect(sql).toMatch(/revoke all on function billing\.read_billing_history\(uuid\) from public, anon, authenticated, service_role;/)
    expect(sql).toMatch(/grant execute on function billing\.read_billing_history\(uuid\) to service_role;/)
    expect(sql).not.toMatch(/grant[^;]*to[^;]*(anon|authenticated|public)/i)
    expect(sql).toMatch(/request\.jwt\.claims/)
    expect(sql).toMatch(/= 'service_role'/)
  })

  it('reads only the given user and returns no provider, customer or instrument data', () => {
    const sql = code(migration)
    expect(sql).toMatch(/where user_id = p_user_id and status = 'consumed'/)
    expect(sql).toMatch(/where s\.user_id = p_user_id and r\.status = 'succeeded'/)
    expect(sql).not.toMatch(/provider_checkout_ref|provider_customer_ref|provider_event_id|provider_hosted_url|instrument|fingerprint|expected_customer_ref|observed_transaction_id/)
    expect(sql).not.toMatch(/\b(insert|update|delete|truncate|alter|drop)\b/i)
  })

  it('the overview route uses the verified user id, never a client-supplied one', () => {
    const handler = route.slice(route.indexOf('async function handleOverview'), route.indexOf('async function handleSumUpLiveCheck'))
    expect(handler).toMatch(/readBillingOverview\(auth\.user\.id\)/)
    expect(handler).not.toMatch(/readBillingOverview\(request/)
  })
})

describe('#236 billing overview reader', () => {
  afterEach(() => {})

  function client({ historyError = null } = {}) {
    const calls = { rpc: [], tables: [] }
    const query = (table) => {
      const q = {
        eq() { return q },
        in() { return q },
        select() { return q },
        then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve) },
      }
      calls.tables.push(table)
      return q
    }
    const billing = {
      from: query,
      rpc: async (name, args) => {
        calls.rpc.push({ args, name })
        if (name === 'read_billing_history') {
          return historyError ? { data: null, error: historyError } : { data: { purchases: [], renewals: [] }, error: null }
        }
        return { data: null, error: null }
      },
    }
    return { calls, schema: () => billing }
  }

  it('asks for the history of exactly the given user and never reads the locked tables directly', async () => {
    const db = client()
    const overview = await readBillingOverview('user-1', db)
    expect(overview).toMatchObject({ extraScans: 0, history: [], historyAvailable: true, nextCharge: null })
    expect(db.calls.rpc.filter((call) => call.name === 'read_billing_history')).toEqual([{ args: { p_user_id: 'user-1' }, name: 'read_billing_history' }])
    expect(db.calls.tables).not.toContain('checkout_intents')
    expect(db.calls.tables).not.toContain('sumup_renewal_attempts')
  })

  it('still shows the rest of the overview when the history cannot be read', async () => {
    const overview = await readBillingOverview('user-1', client({ historyError: { message: 'permission denied' } }))
    expect(overview).toMatchObject({ history: [], historyAvailable: false, nextCharge: null })
  })
})
