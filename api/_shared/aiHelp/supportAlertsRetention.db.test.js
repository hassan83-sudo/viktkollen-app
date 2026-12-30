// Customer Service email alerts and 24-month retention, run against the real
// support migrations in an in-memory PostgreSQL (PGlite, which has no pg_cron,
// so the schedules are skipped exactly as in staging).
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let db
const paid = '20000000-0000-4000-8000-000000000001'
const free = '20000000-0000-4000-8000-000000000002'
const admin = '20000000-0000-4000-8000-000000000003'
let oldTicket

const before = [
  '20261017091445_paid_customer_support.sql',
  '20261017180000_support_alert_delivery.sql',
  '20261129151000_support_queue_lanes.sql',
  '20261130083020_support_priority_queues.sql',
  '20261222123000_support_request_more_scans.sql',
  '20261224120000_support_customer_redesign.sql',
  '20261224153000_support_ticket_number_sequence_grants.sql',
  '20261230140000_support_problem_reports.sql',
  '20261230143000_support_attachment_base64.sql',
]
const migration = (file) => readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url), 'utf8')

async function ticket(user, { priority = 'normal', category = 'technical', minutes = 0 } = {}) {
  const { rows } = await db.query(
    `insert into support.tickets(user_id, request_id, category, priority, thread, created_at, updated_at)
     values ($1, $2, $3, $4, '[{"role":"customer","message":"Help"}]'::jsonb, now() - make_interval(mins => $5), now() - make_interval(mins => $5))
     returning id, version`, [user, randomUUID(), category, priority, minutes])
  return rows[0]
}
const claim = async (limit = 20) => (await db.query('select * from support.claim_pending_alerts($1)', [limit])).rows
const markSent = (rows) => Promise.all(rows.map((r) => db.query(
  `update support.alert_deliveries set state = 'sent', sent_at = now() where ticket_id = $1 and ticket_version = $2`, [r.ticket_id, r.ticket_version])))

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create schema billing;
    create table billing.plans(plan_id text primary key, price_minor integer);
    create table billing.subscriptions(user_id uuid, plan_id text, status text, current_period_start timestamptz, current_period_end timestamptz, past_due_grace_until timestamptz);
    create function billing.has_billing_admin(p_user uuid) returns boolean language sql as $$ select p_user = '${admin}'::uuid $$;
    grant usage on schema billing to service_role;
    grant select on all tables in schema billing to service_role;
    insert into auth.users values('${paid}'),('${free}'),('${admin}');
    insert into billing.plans values('plan.free',0),('premium',400);
    insert into billing.subscriptions values ('${paid}','premium','ACTIVE', now()-interval '1 day', now()+interval '1 month', null);
  `)
  for (const file of before) await db.exec(migration(file))
  // A ticket that is already waiting before alerts are switched on.
  oldTicket = await ticket(free, { minutes: 60 })
  await db.exec(migration('20261230160000_support_alerts_retention.sql'))
}, 60000)
afterAll(async () => { await db?.close() })

describe('support email alerts', () => {
  it('does not mail tickets that were already waiting when alerts were switched on', async () => {
    const { rows } = await db.query('select state from support.alert_deliveries where ticket_id = $1', [oldTicket.id])
    expect(rows).toEqual([{ state: 'skipped' }])
    expect(await claim()).toEqual([])
  })

  it('alerts free and paying customers on the same terms: high priority first, then oldest', async () => {
    const freeNormal = await ticket(free, { minutes: 30 })
    const paidNormal = await ticket(paid, { minutes: 20 })
    const freeHigh = await ticket(free, { priority: 'high', minutes: 10 })
    const rows = await claim()
    expect(rows.map((r) => r.ticket_id)).toEqual([freeHigh.id, freeNormal.id, paidNormal.id])
    // A second run while the first is sending claims nothing again.
    expect(await claim()).toEqual([])
    await markSent(rows)
    expect(await claim()).toEqual([])
  })

  it('does not let already-sent tickets fill the batch and starve a new one', async () => {
    const sent = []
    for (let i = 0; i < 25; i++) sent.push(await ticket(paid, { minutes: 100 + i }))
    await markSent(await claim(50))
    const fresh = await ticket(free)
    expect((await claim(20)).map((r) => r.ticket_id)).toEqual([fresh.id])
  })

  it('alerts again when the customer writes in the same ticket, and retries a failed send', async () => {
    const t = await ticket(free)
    await markSent(await claim())
    await db.query('update support.tickets set version = version + 1, updated_at = now() where id = $1', [t.id])
    const [again] = await claim()
    expect(again).toEqual({ ticket_id: t.id, ticket_version: t.version + 1 })
    await db.query(`update support.alert_deliveries set state = 'failed' where ticket_id = $1 and ticket_version = $2`, [t.id, again.ticket_version])
    expect(await claim()).toEqual([again])
  })

  it('still alerts a ticket that arrived during an outage, and never one that is no longer waiting', async () => {
    const duringOutage = await ticket(free, { minutes: 5 * 24 * 60 })
    const handled = await ticket(paid)
    await db.query(`update support.tickets set notification_pending = false where id = $1`, [handled.id])
    expect((await claim()).map((r) => r.ticket_id)).toEqual([duringOutage.id])
  })

  it('sends a backlog at most 20 per run and catches up on the following runs', async () => {
    await markSent(await claim(50))
    for (let i = 0; i < 25; i++) await ticket(free, { minutes: 60 - i })
    const first = await claim()
    expect(first).toHaveLength(20)
    await markSent(first)
    expect(await claim()).toHaveLength(5)
  })
})

describe('support retention', () => {
  it('deletes answered and resolved tickets 24 months after their last activity, with their screenshots', async () => {
    const at = (t, months, status) => db.query(
      `update support.tickets set status = $3, updated_at = now() - make_interval(months => $2) where id = $1`, [t.id, months, status])
    const oldResolved = await ticket(free)
    const oldAnswered = await ticket(paid)
    const youngResolved = await ticket(free)
    const oldOpen = await ticket(free)
    await at(oldResolved, 25, 'resolved')
    await at(oldAnswered, 25, 'answered')
    await at(youngResolved, 23, 'resolved')
    await at(oldOpen, 25, 'open')
    await db.query(`insert into support.ticket_attachments(ticket_id, user_id, content_type, byte_size, data)
      values ($1, $2, 'image/png', 72, decode('89504e470d0a1a0a' || repeat('07', 64), 'hex'))`, [oldResolved.id, free])

    const { rows: [{ removed }] } = await db.query('select support.purge_closed_tickets() as removed')
    expect(removed).toBe(2)
    const left = (await db.query('select id from support.tickets where id = any($1::uuid[])',
      [[oldResolved.id, oldAnswered.id, youngResolved.id, oldOpen.id]])).rows.map((r) => r.id).sort()
    expect(left).toEqual([youngResolved.id, oldOpen.id].sort())
    const attachments = await db.query('select count(*)::int as n from support.ticket_attachments where ticket_id = $1', [oldResolved.id])
    expect(attachments.rows[0].n).toBe(0)
  })

  it('keeps the purge and the alert claim away from app users', async () => {
    const { rows } = await db.query(`select
      has_function_privilege('authenticated', 'support.purge_closed_tickets(timestamptz)', 'execute') as purge_auth,
      has_function_privilege('service_role', 'support.purge_closed_tickets(timestamptz)', 'execute') as purge_service,
      has_function_privilege('anon', 'support.claim_pending_alerts(integer)', 'execute') as claim_anon,
      has_function_privilege('service_role', 'support.claim_pending_alerts(integer)', 'execute') as claim_service`)
    expect(rows[0]).toEqual({ purge_auth: false, purge_service: false, claim_anon: false, claim_service: true })
  })
})
