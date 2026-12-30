// Reminder push dispatch: the real privilege-hardening migration and the grant
// that restores what the reminder-push Edge Function needs, in an in-memory
// PostgreSQL (PGlite). The function uses the service_role key.
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let db
const user = '30000000-0000-4000-8000-000000000001'
const migration = (file) => readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8')
const otherTables = ['place_family_members', 'place_location_shares', 'place_e2ee_live_locations', 'place_trip_shares',
  'place_shared_route_points', 'place_safety_alerts', 'place_safe_places', 'place_voice_calls',
  'place_voice_call_signals', 'social_locations', 'social_board_posts', 'social_room_videos']

async function asServiceRole(sql, params = []) {
  await db.exec('set role service_role')
  try { return await db.query(sql, params) } finally { await db.exec('reset role') }
}
const dueQuery = `select id, next_run_at from public.reminder_push_schedules
  where enabled and not paused and not archived and next_run_at <= now() order by next_run_at limit 100`
// The Edge Function's claim: update only if next_run_at is still the value it read.
const claimQuery = `update public.reminder_push_schedules set last_sent_at = now(), next_run_at = $3, updated_at = now()
  where id = $1 and next_run_at = $2 returning id`

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    insert into auth.users values ('${user}');
    ${otherTables.map((t) => `create table public.${t}(id uuid primary key default gen_random_uuid());`).join('\n')}
    create table public.reminder_push_schedules (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      reminder_id text not null, title text not null, schedule_type text not null,
      reminder_time time, days_of_week text[] not null default '{}', interval_minutes integer not null default 0,
      timezone text not null default 'Europe/Stockholm',
      enabled boolean not null default true, paused boolean not null default false, archived boolean not null default false,
      snoozed_until timestamptz, next_run_at timestamptz, last_sent_at timestamptz,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      unique (user_id, reminder_id)
    );
    alter table public.reminder_push_schedules enable row level security;
    create policy "Users can read own reminder push schedules" on public.reminder_push_schedules for select using (user_id = auth.uid());
    create policy "Users can update own reminder push schedules" on public.reminder_push_schedules for update using (user_id = auth.uid());
    grant all on all tables in schema public to anon, authenticated, service_role;
    insert into public.reminder_push_schedules(user_id, reminder_id, title, schedule_type, interval_minutes, next_run_at)
      values ('${user}', 'r1', 'Drink water', 'interval', 60, now() - interval '1 minute');
  `)
  await db.exec(migration('20260924110000_public_table_minimum_privileges.sql'))
}, 60000)
afterAll(async () => { await db?.close() })

describe('reminder push service privileges', () => {
  it('reproduces the production error after the hardening migration alone', async () => {
    await expect(asServiceRole(dueQuery)).rejects.toThrow('permission denied for table reminder_push_schedules')
  })

  it('lets the dispatcher read and update schedules, and nothing more, after the grant', async () => {
    await db.exec(migration('20261230190000_reminder_push_service_role_grant.sql'))
    const { rows } = await asServiceRole(dueQuery)
    expect(rows).toHaveLength(1)
    const { rows: privileges } = await db.query(`select grantee, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'reminder_push_schedules' and grantee in ('anon','authenticated','service_role')
      order by grantee, privilege_type`)
    expect(privileges).toEqual([
      { grantee: 'authenticated', privilege_type: 'DELETE' },
      { grantee: 'authenticated', privilege_type: 'INSERT' },
      { grantee: 'authenticated', privilege_type: 'SELECT' },
      { grantee: 'authenticated', privilege_type: 'UPDATE' },
      { grantee: 'service_role', privilege_type: 'SELECT' },
      { grantee: 'service_role', privilege_type: 'UPDATE' },
    ])
    await expect(asServiceRole('delete from public.reminder_push_schedules')).rejects.toThrow('permission denied')
    await expect(asServiceRole(`insert into public.reminder_push_schedules(user_id, reminder_id, title, schedule_type) values ('${user}','x','x','once')`)).rejects.toThrow('permission denied')
  })

  it('sends one occurrence once even when two dispatch runs overlap', async () => {
    const { rows: [row] } = await asServiceRole(dueQuery)
    const next = new Date(Date.now() + 3600000).toISOString()
    const first = await asServiceRole(claimQuery, [row.id, row.next_run_at, next])
    const second = await asServiceRole(claimQuery, [row.id, row.next_run_at, next])
    expect(first.rows).toHaveLength(1)
    expect(second.rows).toHaveLength(0)
    expect((await asServiceRole(dueQuery)).rows).toHaveLength(0)
  })

  it('gives a claimed reminder back only if nobody changed it after the claim', async () => {
    await db.query(`update public.reminder_push_schedules set next_run_at = now() - interval '1 minute', updated_at = '2026-12-01T00:00:00Z'`)
    const { rows: [row] } = await asServiceRole(dueQuery)
    const claimedAt = '2026-12-30T15:00:00.000Z'
    await asServiceRole(`update public.reminder_push_schedules set next_run_at = now() + interval '1 hour', last_sent_at = now(), updated_at = $2 where id = $1`, [row.id, claimedAt])
    const release = `update public.reminder_push_schedules set next_run_at = $3, last_sent_at = null, updated_at = now()
      where id = $1 and updated_at = $2 returning id`
    expect((await asServiceRole(release, [row.id, claimedAt, row.next_run_at])).rows).toHaveLength(1)
    expect((await asServiceRole(dueQuery)).rows).toHaveLength(1)
    // A second release, or one after a customer edit, changes nothing.
    expect((await asServiceRole(release, [row.id, claimedAt, row.next_run_at])).rows).toHaveLength(0)
  })

  it('uses the same conditional claim in the Edge Function', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
    expect(source).toContain(".eq('next_run_at', row.next_run_at).eq('updated_at', row.updated_at)")
    expect(source).toContain(".eq('enabled', true).eq('paused', false).eq('archived', false).select('id')")
    expect(source).toContain(".eq('id', row.id).eq('updated_at', claimedAt).select('id')")
    expect(source).toContain('return json({ ok, ...summary }, ok ? 200 : 500)')
  })
})
