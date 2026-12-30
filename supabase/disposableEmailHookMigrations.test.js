import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Sprint 4B: the Postgres "Before User Created" hook must end up as the
// version with statistics and fail-safe checks. An older migration that
// redefines public.auth_before_user_created (for example part A of
// 20261224200000_trial_abuse_protection.sql on claude/sumup-sandbox-test)
// would put the old hook back if it were applied later, so it may not land
// next to these files. See docs/SPRINT_4B_DISPOSABLE_EMAIL_HOOK.md.

const directory = new URL('./migrations/', import.meta.url)
const HOOK = /create\s+or\s+replace\s+function\s+public\.auth_before_user_created\s*\(/i
const DOMAIN_CHECK = /create\s+or\s+replace\s+function\s+billing\.email_domain_disposable\s*\(/i
const EXISTING = '20261230052907_disposable_email_hook_existing.sql'
const CURRENT = '20261230052921_disposable_email_hook_stats.sql'
const PRIVILEGES = '20261230101500_disposable_email_hook_privileges.sql'

const migrations = readdirSync(directory)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => ({ name, sql: readFileSync(new URL(name, directory), 'utf8') }))

describe('Before User Created hook migrations', () => {
  it('defines the hook only in the two Sprint 4B migrations, the current one last', () => {
    const defining = migrations.filter((m) => HOOK.test(m.sql)).map((m) => m.name)
    expect(defining).toEqual([EXISTING, CURRENT])
  })

  it('defines the domain check only in the migration that documents the existing solution', () => {
    expect(migrations.filter((m) => DOMAIN_CHECK.test(m.sql)).map((m) => m.name)).toEqual([EXISTING])
  })

  it('keeps the current hook volatile, fail-safe and recording statistics, and runnable only by Auth', () => {
    const sql = migrations.find((m) => m.name === CURRENT).sql
    const body = sql.slice(sql.search(HOOK))
    expect(body).toMatch(/\bvolatile\b/i)
    expect(body).toMatch(/billing\.email_domain_disposable\(email\)/)
    expect(body).toMatch(/security_center\.record_auth_hook\(/)
    expect((body.match(/exception when others then/gi) || []).length).toBe(2)
    expect(sql).toMatch(/revoke all on function public\.auth_before_user_created\(jsonb\) from public, anon, authenticated;/)
    expect(sql).toMatch(/grant execute on function public\.auth_before_user_created\(jsonb\) to supabase_auth_admin;/)
  })

  it('only adds allow overrides and never deletes from the domain list or overrides', () => {
    const sql = migrations.filter((m) => [EXISTING, CURRENT].includes(m.name)).map((m) => m.sql).join('\n')
    expect(sql).not.toMatch(/delete\s+from\s+billing\.(disposable_email_domains|email_domain_overrides)/i)
    expect(sql).not.toMatch(/truncate/i)
    expect(sql).toMatch(/on conflict \(domain\) do nothing/)
  })

  it('leaves the hook runnable only by Auth and hook statistics writable only by the hook', () => {
    const names = migrations.map((m) => m.name)
    expect(names.indexOf(PRIVILEGES)).toBeGreaterThan(names.indexOf(CURRENT))
    const sql = migrations.find((m) => m.name === PRIVILEGES).sql
    for (const line of [
      'revoke execute on function public.auth_before_user_created(jsonb) from service_role;',
      'revoke execute on function public.security_center_record_auth_hook(text, boolean) from service_role;',
      'revoke execute on function security_center.record_auth_hook(text, boolean) from service_role;',
      'revoke all on security_center.auth_hook_receipts from service_role;',
      'revoke insert, update, delete on security_center.auth_hook_status from service_role;',
      'grant select on security_center.auth_hook_status to service_role;',
      'grant execute on function public.security_center_auth_hook_state() to service_role;',
      'grant execute on function public.auth_before_user_created(jsonb) to supabase_auth_admin;',
    ]) expect(sql).toContain(line)
    // No later migration may hand the write paths back to the server.
    const later = migrations.filter((m) => m.name > PRIVILEGES).map((m) => m.sql).join('\n')
    expect(later).not.toMatch(/grant[^;]*(record_auth_hook|auth_before_user_created|auth_hook_receipts)[^;]*to\s+service_role/i)
  })
})
