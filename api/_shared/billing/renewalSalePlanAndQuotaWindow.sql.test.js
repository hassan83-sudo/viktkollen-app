import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const sql = readFileSync(join(root, 'supabase/migrations/20261223100000_billing_renewal_sale_plan_and_recurring_quota_window.sql'), 'utf8')

function functionBody(name) {
  const start = sql.indexOf(`create or replace function billing.${name}`)
  const lower = sql.toLowerCase()
  const startAny = start >= 0 ? start : lower.indexOf(`create or replace function billing.${name}`)
  expect(startAny).toBeGreaterThanOrEqual(0)
  const end = sql.indexOf('$function$;', startAny)
  return sql.slice(startAny, end)
}

describe('renewal sale plan and recurring quota window migration', () => {
  it('records a renewal with the scheduled next-period plan when one is pending', () => {
    for (const name of ['log_renewal_sale', 'guard_renewal_market']) {
      const body = functionBody(name)
      expect(body).toMatch(/pending_change = 'next_period' and pending_plan is not null/)
      expect(body).toMatch(/where p\.plan_id = pending_plan and p\.active = true/)
      expect(body).toMatch(/where p\.plan_id = sub_plan and \(sub_version is null or p\.version = sub_version\)/)
    }
  })

  it('keeps an attempt snapshot ahead of the fallback and keeps the sale log failure-safe', () => {
    const body = functionBody('log_renewal_sale')
    expect(body.indexOf("attempt->>'expected_amount_minor'")).toBeLessThan(body.indexOf("pending_change = 'next_period'"))
    expect(body).toMatch(/exception when others then\s+insert into billing\.sale_record_failures/)
  })

  it('gives new recurring SumUp subscriptions the paid-period quota window', () => {
    const body = sql.slice(sql.toLowerCase().indexOf('create or replace function billing.activate_verified_sumup_setup'))
    expect(body).toMatch(/set quota_window = 'subscription'\s+where subscription_id = created\.subscription_id\s+and quota_window = 'calendar';/)
    expect(body).toMatch(/raise exception 'quota_window_not_set'/)
    expect(body.indexOf("set quota_window = 'subscription'")).toBeLessThan(body.indexOf('perform billing.bind_verified_sumup_instrument'))
  })

  it('changes no existing rows and keeps the functions private', () => {
    const outsideFunctions = sql.replace(/\$function\$[\s\S]*?\$function\$/g, '')
    expect(outsideFunctions).not.toMatch(/\b(update|delete|insert)\b/i)
    expect(sql).toMatch(/revoke all on function billing\.log_renewal_sale\(\) from public, anon, authenticated, service_role;/)
    expect(sql).toMatch(/revoke all on function billing\.guard_renewal_market\(\) from public, anon, authenticated, service_role;/)
    expect(sql).toMatch(/grant execute on function billing\.activate_verified_sumup_setup\([^)]*\) to service_role;/)
  })
})
