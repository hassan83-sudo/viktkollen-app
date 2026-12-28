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
  '../../../supabase/migrations/20261120120000_support_bulk_delay_notice.sql',
  '../../../supabase/migrations/20261128080300_support_billing_access.sql',
  '../../../supabase/migrations/20261129151000_support_queue_lanes.sql',
  '../../../supabase/migrations/20261130083020_support_priority_queues.sql',
  '../../../supabase/migrations/20261222123000_support_request_more_scans.sql',
  '../../../supabase/migrations/20261224120000_support_customer_redesign.sql',
  '../../../supabase/migrations/20261224153000_support_ticket_number_sequence_grants.sql',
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
beforeEach(async () => { await db.exec('delete from support.tickets; update support.queue_turn set paid_since_free=0') })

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

  it('gives three paid turns then a free turn repeatedly while preserving FIFO', async () => {
    const freeId = await addTicket(free, 120)
    await addTicket(free, 100)
    for (let i = 0; i < 7; i++) await addTicket(paid, 200 - i)
    for (const lane of ['paid','paid','paid','free','paid','paid','paid','free','paid']) {
      const list = await call('admin', admin, 'list')
      expect(list.next.lane).toBe(lane)
      expect(list.next.id).toBe(list.queues[lane].tickets[0].id)
      if (lane === 'free') expect(list.queues.free.tickets[0].due).toBe(true)
      await call('admin', admin, 'update', { ticketId: list.next.id, version: 1, status: 'resolved', priority: 'normal' })
    }
    expect((await call('admin', admin, 'list')).waiting.total).toBe(0)
    expect((await call('customer', free, 'list')).tickets.find(t => t.id === freeId).queueNumber).toBeNull()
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

  it('serves 100000 cases with indexed lightweight classification and bounded thread payloads', async () => {
    const oldestFree = await addTicket(free, 2000)
    await db.exec(`insert into auth.users select md5('queue-user-'||g)::uuid from generate_series(1,10000) g;
      insert into billing.subscriptions select md5('queue-user-'||g)::uuid,'premium','ACTIVE',now()-interval '1 day',now()+interval '1 month',null from generate_series(1,10000) g where g % 2=0`)
    await db.query(
      `insert into support.tickets (user_id, request_id, category, priority, status, thread, created_at)
       select md5('queue-user-'||((g-1)%10000+1))::uuid, gen_random_uuid(), 'technical', 'normal', 'open',
         jsonb_build_array(jsonb_build_object('role','customer','message','q','at',now())),
         now() - (g * interval '1 second')
       from generate_series(1, 100000) g`,
    )
    await db.exec('analyze support.tickets; analyze billing.subscriptions')
    await db.exec('vacuum support.tickets')
    const started = performance.now()
    const first = await call('admin', admin, 'list', { pagePaid: 1, pageFree: 1 })
    const elapsed = performance.now() - started
    const last = await call('admin', admin, 'list', { pagePaid: 1000, pageFree: 1001 })
    expect(first.waiting).toEqual({ paid: 50000, free: 50001, total: 100001 })
    expect(first.queues.paid.pageCount).toBe(1000)
    expect(first.queues.paid.tickets).toHaveLength(50)
    expect(first.queues.free.tickets[0]).toMatchObject({ id: oldestFree, queueNumber: 1 })
    expect(last.queues.free.tickets[0].queueNumber).toBe(50001)
    expect(first.tickets).toHaveLength(100)
    expect(last.queues.paid.tickets).toHaveLength(50)
    expect(last.queues.paid.tickets[0].queueNumber).toBe(49951)
    expect(last.queues.paid.tickets[49].queueNumber).toBe(50000)
    expect(first.next.lane).toBe('paid')
    const { rows } = await db.query("select prosrc from pg_proc where oid='support.waiting_queue()'::regprocedure")
    const plan = (await db.query(`explain (analyze, buffers) ${rows[0].prosrc}`)).rows.map(r => r['QUERY PLAN']).join('\n')
    expect(plan).not.toMatch(/queue_is_paid|SubPlan/)
    const fifoPlan = (await db.query("explain (analyze, buffers) select id,user_id,created_at from support.tickets where status in ('open','in_progress') order by created_at,id limit 50")).rows.map(r => r['QUERY PLAN']).join('\n')
    expect(fifoPlan).toMatch(/support_waiting_fifo_covering/)
    console.info(`100001 support cases / 10002 customers: first list ${Math.round(elapsed)} ms`)
    expect(elapsed).toBeLessThan(10000)
  }, 120000)

  it('clamps an emptied last page and recalculates numbers after completion and reopening', async () => {
    await db.query(`insert into support.tickets(user_id,request_id,category,thread,created_at)
      select $1,gen_random_uuid(),'billing','[{"role":"customer","message":"q"}]'::jsonb,now()-(g*interval '1 second') from generate_series(1,51) g`, [free])
    const last = await call('admin', admin, 'list', { pageFree: 2 })
    const id = last.queues.free.tickets[0].id
    await call('admin', admin, 'update', { ticketId: id, version: 1, status: 'resolved', priority: 'normal' })
    const clamped = await call('admin', admin, 'list', { pageFree: 2 })
    expect(clamped.queues.free.page).toBe(1)
    expect(clamped.queues.free.tickets).toHaveLength(50)
    expect(clamped.queues.free.tickets.map(t => t.queueNumber)).toEqual(Array.from({length:50},(_,i)=>i+1))
    await call('admin', admin, 'update', { ticketId: id, version: 2, status: 'open', priority: 'normal' })
    expect((await call('admin', admin, 'list', { pageFree: 2 })).queues.free.tickets[0]).toMatchObject({ id, queueNumber: 51 })
  })

  it('only advances the shared turn when waiting work is actually completed', async () => {
    const id = await addTicket(paid, 30)
    await addTicket(free, 20)
    const readTurn = async () => (await db.query('select paid_since_free from support.queue_turn')).rows[0].paid_since_free
    await call('admin', admin, 'update', { ticketId: id, version: 1, status: 'in_progress', priority: 'high' })
    expect(await readTurn()).toBe(0)
    const sent = await db.query('select support.bulk_delay_notice($1,10,null) as result', [admin])
    expect(sent.rows[0].result.sentCount).toBe(2)
    expect(await readTurn()).toBe(0)
    await call('admin', admin, 'reply', { ticketId: id, version: 3, message: 'Svar' })
    expect(await readTurn()).toBe(1)
    await call('admin', admin, 'update', { ticketId: id, version: 4, status: 'resolved', priority: 'normal' })
    expect(await readTurn()).toBe(1)
    for (const role of ['anon','authenticated']) {
      await db.exec(`set role ${role}`)
      await expect(db.query('select * from support.queue_turn')).rejects.toMatchObject({ code: '42501' })
      await expect(db.query('select * from support.waiting_queue()')).rejects.toMatchObject({ code: '42501' })
      await expect(db.query("select nextval('support.ticket_number_seq')")).rejects.toMatchObject({ code: '42501' })
      await db.exec('reset role')
    }
  })

  it('lets service_role allocate ticket numbers while browser roles cannot', async () => {
    await db.exec('set role service_role')
    const viaApi = await call('customer', paid, 'create', { requestId: randomUUID(), category: 'other', message: 'Via service_role' })
    await db.exec('reset role')
    expect(viaApi.ok).toBe(true)
    expect(viaApi.ticket.ticket_number).toBeGreaterThanOrEqual(100)
  })

  it('still lets a free customer open a billing case in the free queue', async () => {
    const created = await call('customer', free, 'create', { requestId: randomUUID(), category: 'billing', message: 'Kvitto saknas' })
    expect(created.ok).toBe(true)
    const list = await call('admin', admin, 'list')
    expect(list.waiting).toEqual({ paid: 0, free: 1, total: 1 })
    expect(list.queues.free.tickets[0].queueNumber).toBe(1)
    expect(await call('customer', free, 'create', { requestId: randomUUID(), category: 'technical', message: 'Annat' })).toMatchObject({ code: 'PAID_SUPPORT_REQUIRED' })
  })

  it('lets a free customer request more scans in the free queue', async () => {
    const created = await call('customer', free, 'create', { requestId: randomUUID(), category: 'request_more_scans', message: 'Requested scans: 900\n\nWorkshop.' })
    expect(created.ok).toBe(true)
    expect(created.ticket.category).toBe('request_more_scans')
    expect(created.ticket.priority).toBe('high')
    const list = await call('admin', admin, 'list')
    expect(list.waiting).toEqual({ paid: 0, free: 1, total: 1 })
  })

  it('lets a paying customer request more scans in the paid queue', async () => {
    const created = await call('customer', paid, 'create', { requestId: randomUUID(), category: 'request_more_scans', message: 'Requested scans: 300\n\nClassroom.' })
    expect(created.ok).toBe(true)
    expect(created.ticket.category).toBe('request_more_scans')
    const list = await call('admin', admin, 'list')
    expect(list.waiting).toEqual({ paid: 1, free: 0, total: 1 })
    expect(list.queues.paid.tickets[0].category).toBe('request_more_scans')
  })

  it('assigns a permanent ticket number and accepts 5000-character messages including international text', async () => {
    const created = await call('customer', paid, 'create', { requestId: randomUUID(), category: 'other', message: 'Åäö 你好' })
    expect(created.ticket.ticket_number).toBeGreaterThanOrEqual(100)
    await db.query("update support.tickets set updated_at=now()-interval '6 seconds' where id=$1", [created.ticket.id])
    const long = `${'x'.repeat(4998)}Äö`
    const reply = await call('admin', admin, 'reply', { ticketId: created.ticket.id, version: created.ticket.version, message: long })
    expect(reply.ok).toBe(true)
    expect(reply.ticket.thread[reply.ticket.thread.length - 1].message).toHaveLength(5000)
    expect(await call('admin', admin, 'reply', { ticketId: created.ticket.id, version: reply.ticket.version, message: `${long}y` })).toMatchObject({ code: 'INVALID_REQUEST' })
  })

  it('lets a customer keep several waiting tickets and still list older pages', async () => {
    const ids = []
    for (let i = 0; i < 4; i++) {
      await db.query("update support.tickets set updated_at=now()-interval '6 seconds' where user_id=$1", [paid])
      const created = await call('customer', paid, 'create', { requestId: randomUUID(), category: 'other', message: `Q${i}` })
      expect(created.ok).toBe(true)
      ids.push(created.ticket.id)
    }
    const list = await call('customer', paid, 'list')
    expect(list.tickets.length).toBeGreaterThanOrEqual(4)
    await db.query(
      `insert into support.tickets (user_id, request_id, category, priority, status, thread, created_at, updated_at)
       select $1, gen_random_uuid(), 'other', 'normal', 'answered',
         jsonb_build_array(jsonb_build_object('role','customer','message','old','at',now())),
         now() - (g * interval '1 day'), now() - (g * interval '1 day')
       from generate_series(1, 120) g`,
      [paid],
    )
    const page1 = await call('customer', paid, 'list', { page: 1 })
    const page2 = await call('customer', paid, 'list', { page: 2 })
    expect(page1.pageSize).toBe(100)
    expect(page1.tickets).toHaveLength(100)
    expect(page2.tickets.length).toBeGreaterThan(0)
    expect(page1.tickets[0].id).not.toBe(page2.tickets[0].id)
    expect(page1.tickets.every(ticket => ticket.user_id === undefined)).toBe(true)
  })

  it('does not cap a conversation at 500 messages', async () => {
    const created = await call('customer', paid, 'create', { requestId: randomUUID(), category: 'other', message: 'Long thread' })
    const items = Array.from({ length: 500 }, (_, index) => (
      `{"role":"${index % 2 ? 'support' : 'customer'}","message":"m${index}"}`
    )).join(',')
    await db.query(
      `update support.tickets set thread = $2::jsonb, version = 2, updated_at = now() - interval '6 seconds' where id = $1`,
      [created.ticket.id, `[${items}]`],
    )
    const reply = await call('customer', paid, 'reply', { ticketId: created.ticket.id, version: 2, message: 'Still allowed' })
    expect(reply.ok).toBe(true)
    expect(reply.ticket.thread).toHaveLength(501)
  })
})
