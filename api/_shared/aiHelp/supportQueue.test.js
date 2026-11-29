import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

let db
const paid = '10000000-0000-4000-8000-000000000011'
const free = '10000000-0000-4000-8000-000000000012'
const admin = '10000000-0000-4000-8000-000000000013'
const migrations = [
  '../../../supabase/migrations/20261017091445_paid_customer_support.sql',
  '../../../supabase/migrations/20261128080300_support_billing_access.sql',
  '../../../supabase/migrations/20261129151000_support_queue_lanes.sql',
]

async function call(kind, actor, action, body = {}) {
  const result = await db.query(`select support.${kind}_command($1,$2,$3::jsonb) as result`, [actor, action, JSON.stringify(body)])
  return result.rows[0].result
}

async function addTicket(userId, minutesAgo, status = 'open') {
  const result = await db.query(
    `insert into support.tickets (user_id, request_id, category, priority, status, thread, created_at)
     values ($1, gen_random_uuid(), 'technical', 'normal', $2,
       jsonb_build_array(jsonb_build_object('role','customer','message','q','at',now())),
       now() - ($3::int * interval '1 minute'))
     returning id::text`,
    [userId, status, minutesAgo],
  )
  return result.rows[0].id
}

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
    insert into billing.plans values('plan.free',0),('premium',400),('plan.trial.30days',0);
    insert into billing.subscriptions values('${paid}','premium','ACTIVE', now()-interval '1 day',now()+interval '1 month',null);
  `)
  for (const file of migrations) {
    await db.exec(readFileSync(new URL(file, import.meta.url), 'utf8'))
  }
}, 30000)

afterAll(async () => { await db?.close() })
beforeEach(async () => { await db.exec('delete from support.tickets') })

describe('support queue lanes', () => {
  it('keeps paying and free cases in separate oldest-first queues with real totals', async () => {
    const olderPaid = await addTicket(paid, 50)
    const newerPaid = await addTicket(paid, 10)
    const olderFree = await addTicket(free, 40)
    const newerFree = await addTicket(free, 5)
    const list = await call('admin', admin, 'list')
    expect(list.waiting).toEqual({ paid: 2, free: 2, total: 4 })
    expect(list.pageSize).toBe(50)
    expect(list.queues.paid.tickets.map(ticket => ticket.id)).toEqual([olderPaid, newerPaid])
    expect(list.queues.paid.tickets.map(ticket => ticket.queueNumber)).toEqual([1, 2])
    expect(list.queues.free.tickets.map(ticket => ticket.id)).toEqual([olderFree, newerFree])
    expect(list.queues.free.tickets.map(ticket => ticket.queueNumber)).toEqual([1, 2])
    expect(list.queues.paid.tickets[0].lane).toBe('paid')
    expect(list.queues.free.tickets[0].lane).toBe('free')
    expect(list.next).toMatchObject({ id: olderPaid, lane: 'paid', queueNumber: 1 })
  })

  it('gives paying cases a head start without leaving an older free case behind newer paid cases', async () => {
    const freeId = await addTicket(free, 120)
    const olderPaid = await addTicket(paid, 200)
    await addTicket(paid, 20)
    await addTicket(paid, 1)
    const before = await call('admin', admin, 'list')
    expect(before.queues.free.tickets[0]).toMatchObject({ id: freeId, queueNumber: 1, due: true })
    expect(before.queues.free.waiting).toBe(1)
    expect(before.next).toMatchObject({ id: olderPaid, lane: 'paid', queueNumber: 1 })
    await call('admin', admin, 'update', { ticketId: olderPaid, version: 1, status: 'resolved', priority: 'normal' })
    const after = await call('admin', admin, 'list')
    expect(after.waiting).toEqual({ paid: 2, free: 1, total: 3 })
    expect(after.queues.paid.tickets.map(ticket => ticket.queueNumber)).toEqual([1, 2])
    expect(after.queues.free.tickets[0].queueNumber).toBe(1)
    expect(after.next).toMatchObject({ id: freeId, lane: 'free', queueNumber: 1 })
  })

  it('renumbers a lane when a case is answered and keeps the other lane', async () => {
    const first = await addTicket(free, 30)
    const second = await addTicket(free, 10)
    await addTicket(paid, 15)
    await call('admin', admin, 'reply', { ticketId: first, version: 1, message: 'Besvarat' })
    const list = await call('admin', admin, 'list')
    expect(list.waiting).toEqual({ paid: 1, free: 1, total: 2 })
    expect(list.queues.free.tickets.map(ticket => [ticket.id, ticket.queueNumber])).toEqual([[second, 1]])
    const own = await call('customer', free, 'list')
    expect(own.tickets.find(ticket => ticket.id === second).queueNumber).toBe(1)
    expect(own.tickets.find(ticket => ticket.id === first).queueNumber).toBeNull()
    expect(own.tickets.every(ticket => ticket.user_id === undefined)).toBe(true)
  })

  it('classifies a live paid plan as paid and a trial as free without changing the subscription row', async () => {
    const trial = '10000000-0000-4000-8000-000000000014'
    const grace = '10000000-0000-4000-8000-000000000015'
    await db.query('insert into auth.users values($1),($2)', [trial, grace])
    await db.query(`insert into billing.subscriptions values
      ($1,'plan.trial.30days','TRIALING', now()-interval '1 day', now()+interval '1 month', null),
      ($2,'premium','PAST_DUE', now()-interval '1 day', now()+interval '1 month', now()+interval '1 day')`, [trial, grace])
    const before = await db.query('select status, plan_id from billing.subscriptions order by user_id')
    await addTicket(trial, 12)
    await addTicket(grace, 11)
    const list = await call('admin', admin, 'list')
    expect(list.queues.free.waiting).toBe(1)
    expect(list.queues.paid.waiting).toBe(1)
    expect(list.queues.paid.tickets[0].user_id).toBe(grace)
    await db.query("update billing.subscriptions set past_due_grace_until = now() - interval '1 minute' where user_id = $1", [grace])
    const moved = await call('admin', admin, 'list')
    expect(moved.waiting).toEqual({ paid: 0, free: 2, total: 2 })
    const after = await db.query('select status, plan_id from billing.subscriptions order by user_id')
    expect(after.rows.map(row => row.plan_id)).toEqual(before.rows.map(row => row.plan_id))
  })

  it('rejects a non-admin and an invalid page without listing the queue', async () => {
    await addTicket(paid, 5)
    expect(await call('admin', free, 'list', { pagePaid: 1 })).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(await call('admin', admin, 'list', { pagePaid: 0 })).toMatchObject({ ok: false, code: 'INVALID_REQUEST' })
    expect(await call('admin', admin, 'list', { pageFree: '2abc' })).toMatchObject({ ok: false, code: 'INVALID_REQUEST' })
  })

  it('pages 50 cases at a time and keeps queue numbers across pages', async () => {
    await db.query(
      `insert into support.tickets (user_id, request_id, category, priority, status, thread, created_at)
       select $1, gen_random_uuid(), 'technical', 'normal', 'open',
         jsonb_build_array(jsonb_build_object('role','customer','message','q','at',now())),
         now() - (g * interval '1 second')
       from generate_series(1, 120) g`,
      [paid],
    )
    const page1 = await call('admin', admin, 'list', { pagePaid: 1, pageFree: 1 })
    const page2 = await call('admin', admin, 'list', { pagePaid: 2 })
    const page3 = await call('admin', admin, 'list', { pagePaid: 3 })
    expect(page1.waiting).toEqual({ paid: 120, free: 0, total: 120 })
    expect(page1.queues.paid.pageCount).toBe(3)
    expect(page1.queues.paid.tickets).toHaveLength(50)
    expect(page1.queues.paid.tickets[0].queueNumber).toBe(1)
    expect(page1.queues.paid.tickets[49].queueNumber).toBe(50)
    expect(page2.queues.paid.tickets.map(ticket => ticket.queueNumber)).toEqual(Array.from({ length: 50 }, (_, index) => index + 51))
    expect(page3.queues.paid.tickets.map(ticket => ticket.queueNumber)).toEqual(Array.from({ length: 20 }, (_, index) => index + 101))
    expect(page1.tickets).toHaveLength(50)
  })

  it('serves a 10000-case queue without returning more than one page', async () => {
    const oldestFree = await addTicket(free, 240)
    await db.query(
      `insert into support.tickets (user_id, request_id, category, priority, status, thread, created_at)
       select $1, gen_random_uuid(), 'technical', 'normal', 'open',
         jsonb_build_array(jsonb_build_object('role','customer','message','q','at',now())),
         now() - (g * interval '1 second')
       from generate_series(1, 10000) g`,
      [paid],
    )
    const first = await call('admin', admin, 'list', { pagePaid: 1, pageFree: 1 })
    const last = await call('admin', admin, 'list', { pagePaid: 200, pageFree: 1 })
    expect(first.waiting).toEqual({ paid: 10000, free: 1, total: 10001 })
    expect(first.queues.paid.pageCount).toBe(200)
    expect(first.queues.paid.tickets).toHaveLength(50)
    expect(first.queues.free.tickets[0]).toMatchObject({ id: oldestFree, queueNumber: 1 })
    expect(first.tickets).toHaveLength(51)
    expect(last.queues.paid.tickets).toHaveLength(50)
    expect(last.queues.paid.tickets[0].queueNumber).toBe(9951)
    expect(last.queues.paid.tickets[49].queueNumber).toBe(10000)
    expect(first.next.lane).toBe('free')
  }, 120000)

  it('still lets a free customer open a billing case in the free queue', async () => {
    const created = await call('customer', free, 'create', { requestId: randomUUID(), category: 'billing', message: 'Kvitto saknas' })
    expect(created.ok).toBe(true)
    const list = await call('admin', admin, 'list')
    expect(list.waiting).toEqual({ paid: 0, free: 1, total: 1 })
    expect(list.queues.free.tickets[0].queueNumber).toBe(1)
    expect(await call('customer', free, 'create', { requestId: randomUUID(), category: 'technical', message: 'Annat' })).toMatchObject({ code: 'PAID_SUPPORT_REQUIRED' })
  })
})
