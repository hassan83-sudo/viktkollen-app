import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { handleUserStatistics, readUserStatistics } from './userStatistics.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const migration = readFileSync(join(root, 'supabase/migrations/20261224180000_admin_user_statistics.sql'), 'utf8')
const schedule = readFileSync(join(root, 'supabase/migrations/20261224180100_account_notice_schedule.sql'), 'utf8')
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))

function responseStub() {
  return {
    body: null,
    headers: {},
    statusCode: 0,
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

describe('User Statistics', () => {
  it('kräver billing-admin och läser ingenting annars', async () => {
    let reads = 0
    const response = responseStub()
    await handleUserStatistics({ method: 'GET', query: {} }, response, {
      read: async () => { reads += 1; return { ok: true, statistics: {} } },
      requireAdmin: async () => ({ ok: false, status: 403, error: { code: 'FORBIDDEN' } }),
    })
    expect(response.statusCode).toBe(403)
    expect(reads).toBe(0)
    expect(response.body.statistics).toBeUndefined()
  })

  it('returnerar statistiken till admin utan cache', async () => {
    const response = responseStub()
    await handleUserStatistics({ method: 'GET', query: {} }, response, {
      read: async () => ({ ok: true, statistics: { users: { total: { customers: 3, all: 12 } } } }),
      requireAdmin: async () => ({ ok: true }),
    })
    expect(response.statusCode).toBe(200)
    expect(response.body.statistics.users.total).toEqual({ customers: 3, all: 12 })
    expect(String(response.headers['Cache-Control'] || '')).toContain('no-store')
  })

  it('tillåter bara GET', async () => {
    const response = responseStub()
    await handleUserStatistics({ method: 'POST', query: {} }, response, { requireAdmin: async () => ({ ok: true }) })
    expect(response.statusCode).toBe(405)
  })

  it('läser via databasfunktionen i billing-schemat', async () => {
    const calls = []
    const client = { schema: (name) => ({ rpc: async (fn) => { calls.push([name, fn]); return { data: { ok: 1 }, error: null } } }) }
    await expect(readUserStatistics({ client })).resolves.toEqual({ ok: true, status: 200, statistics: { ok: 1 } })
    expect(calls).toEqual([['billing', 'admin_user_statistics']])
    await expect(readUserStatistics({ client: null })).resolves.toMatchObject({ ok: false, status: 503 })
  })

  it('databasfunktionerna kan bara köras av servern och lämnar inte ut mejladresser', () => {
    for (const fn of ['admin_user_statistics()', 'account_notice_candidates(integer)', 'admin_daily_report(date)']) {
      expect(migration).toContain(`revoke all on function billing.${fn} from public, anon, authenticated, service_role;`)
      expect(migration).toContain(`grant execute on function billing.${fn} to service_role;`)
    }
    expect(migration.match(/security definer/g)).toHaveLength(5)
    expect(migration.match(/set search_path = ''/g)).toHaveLength(6)
    expect(migration).not.toMatch(/'email',/)
    expect(migration).not.toMatch(/\b(update|delete from)\s+billing\.(subscriptions|plans|quota|sale_records|usage_events)/i)
  })

  it('klassar skanningar efter faktisk kvotreservation och plantilldelning, inte en uppskattad period', () => {
    expect(migration).not.toMatch(/31 days/)
    expect(migration).not.toMatch(/paid_at \+ interval/)
    expect(migration.match(/left join billing\.quota_reservations r on r\.reservation_id = e\.reference_id/g)).toHaveLength(2)
    expect(migration.match(/from billing\.user_plan_assignment_events a/g)).toHaveLength(2)
    expect(migration).toContain("when p_plan_id is null or p_plan_id = '' then 'unclassified'")
    expect(migration).toContain("when p_plan_id like 'plan.trial%' then 'trial'")
    expect(migration).not.toMatch(/\b(insert into|update|delete from)\s+billing\.(quota_reservations|user_plan_assignment_events|usage_events)/i)
  })

  it('schemat använder samma Vault-hemlighet och saknar hemligheter i klartext', () => {
    expect(schedule).toContain("'*/5 * * * *'")
    expect(schedule).toContain('https://infoonthego.vercel.app/api/billing/account-notices')
    expect(schedule).toContain("name = 'payment_monitor_cron_secret'")
    expect(schedule).toContain("extname = 'pg_cron'")
  })

  it('vägarna går till den befintliga admin-funktionen', () => {
    const rewrites = new Map(vercel.rewrites.map((rule) => [rule.source, rule.destination]))
    expect(rewrites.get('/api/billing/user-statistics')).toBe('/api/billing/admin?__vk_route=user_statistics')
    expect(rewrites.get('/api/billing/account-notices')).toBe('/api/billing/admin?__vk_route=account_notices')
    expect(vercel.crons).toEqual([{ path: '/api/billing/sumup-renewal', schedule: '15 3 * * *' }])
  })
})
