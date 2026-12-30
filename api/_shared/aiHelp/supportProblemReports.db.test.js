// Customer support for every registered customer and Report a problem, run
// against the real support migrations in an in-memory PostgreSQL (PGlite).
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let db
const paid = '10000000-0000-4000-8000-000000000001'
const free = '10000000-0000-4000-8000-000000000002'
const admin = '10000000-0000-4000-8000-000000000003'
const trial = '10000000-0000-4000-8000-000000000004'
const expired = '10000000-0000-4000-8000-000000000005'
const other = '10000000-0000-4000-8000-000000000006'
const customers = { paid, free, trial, expired }

const migrations = [
  '20261017091445_paid_customer_support.sql',
  '20261129151000_support_queue_lanes.sql',
  '20261130083020_support_priority_queues.sql',
  '20261222123000_support_request_more_scans.sql',
  '20261224120000_support_customer_redesign.sql',
  '20261224153000_support_ticket_number_sequence_grants.sql',
  '20261230140000_support_problem_reports.sql',
  '20261230143000_support_attachment_base64.sql',
]

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]).toString('base64')

async function command(kind, actor, action, body = {}) {
  const result = await db.query(`select support.${kind}_command($1,$2,$3::jsonb) as result`, [actor, action, JSON.stringify(body)])
  return result.rows[0].result
}
async function report(actor, body, image = null, imageType = null) {
  const result = await db.query('select support.customer_report($1,$2::jsonb,$3,$4) as result', [actor, JSON.stringify(body), image, imageType])
  return result.rows[0].result
}
async function age(ticketId, minutes) {
  // Older tickets, and no 5-second wait between test requests.
  await db.query(`update support.tickets set created_at = now() - make_interval(mins => $2), updated_at = now() - make_interval(mins => $2) where id = $1`, [ticketId, minutes])
}
const reportBody = (extra = {}) => ({ requestId: randomUUID(), message: 'The green dot stayed on after I closed the camera.', problem: 'green_indicator_stays_on', when: 'after_scanning', ...extra })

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
    insert into auth.users values('${paid}'),('${free}'),('${admin}'),('${trial}'),('${expired}'),('${other}');
    insert into billing.plans values('plan.free',0),('premium',400),('plan.trial.30days',0);
    insert into billing.subscriptions values
      ('${paid}','premium','ACTIVE', now()-interval '1 day',now()+interval '1 month',null),
      ('${trial}','plan.trial.30days','TRIALING', now()-interval '1 day',now()+interval '29 days',null),
      ('${expired}','premium','EXPIRED', now()-interval '2 months',now()-interval '1 month',null);
  `)
  for (const file of migrations) {
    await db.exec(readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url), 'utf8'))
  }
}, 60000)
afterAll(async () => { await db?.close() })

describe('customer support for every registered customer', () => {
  it('lets free, trial, paying and expired customers create, read and reply in technical requests', async () => {
    for (const [name, actor] of Object.entries(customers)) {
      const created = await command('customer', actor, 'create', { requestId: randomUUID(), category: 'technical', message: `Help from ${name}` })
      expect(created, name).toMatchObject({ ok: true, ticket: { category: 'technical' } })
      await age(created.ticket.id, 1)
      await db.query(`update support.tickets set thread = thread || '[{"role":"support","message":"Reply"}]'::jsonb, status = 'answered', version = version + 1 where id = $1`, [created.ticket.id])
      const list = await command('customer', actor, 'list')
      expect(list.eligible, name).toBe(true)
      const ticket = list.tickets.find((item) => item.id === created.ticket.id)
      expect(ticket.thread.map((item) => item.role), name).toEqual(['customer', 'support'])
      const reply = await command('customer', actor, 'reply', { ticketId: ticket.id, version: ticket.version, message: 'Thanks' })
      expect(reply, name).toMatchObject({ ok: true, ticket: { status: 'open' } })
      await age(created.ticket.id, 1)
    }
  })

  it('keeps owner isolation, duplicate protection and the rate limit', async () => {
    const created = await command('customer', other, 'create', { requestId: randomUUID(), category: 'other', message: 'Mine' })
    await age(created.ticket.id, 1)
    expect(await command('customer', free, 'reply', { ticketId: created.ticket.id, version: 1, message: 'Not mine' })).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect((await command('customer', free, 'list')).tickets.some((ticket) => ticket.id === created.ticket.id)).toBe(false)
    const requestId = randomUUID()
    const first = await command('customer', other, 'create', { requestId, category: 'other', message: 'Once' })
    const again = await command('customer', other, 'create', { requestId, category: 'other', message: 'Once' })
    expect(again.ticket.id).toBe(first.ticket.id)
    expect(await command('customer', other, 'create', { requestId: randomUUID(), category: 'other', message: 'Too fast' })).toMatchObject({ ok: false, code: 'RATE_LIMITED' })
    await age(first.ticket.id, 1)
  })
})

describe('Report a problem', () => {
  it('creates one technical request with a server-set priority, for a free customer too', async () => {
    const body = reportBody({ priority: 'low', deviceModel: 'iPhone 17 Pro', osVersion: 'iOS 26', runMode: 'pwa', browser: 'Safari 26.2', appVersion: '2026.12.30' })
    const result = await report(free, body)
    expect(result).toMatchObject({ ok: true, ticket: { category: 'technical', priority: 'high', report: {
      source: 'customer_report', problem: 'green_indicator_stays_on', when: 'after_scanning', deviceModel: 'iPhone 17 Pro', runMode: 'pwa',
    } } })
    expect(result.ticket.report.priority).toBeUndefined()
    expect(result.ticket.thread[0]).toMatchObject({ role: 'customer', message: body.message })
    // The same request again returns the same ticket instead of a second one.
    const again = await report(free, body)
    expect(again).toMatchObject({ ok: true, duplicate: true, ticket: { id: result.ticket.id } })
    await age(result.ticket.id, 30)
    const normal = await report(free, reportBody({ problem: 'scanning_problems', when: 'while_scanning' }))
    expect(normal.ticket.priority).toBe('normal')
    await age(normal.ticket.id, 20)
  })

  it('rejects unknown choices, missing fields and extra fields', async () => {
    for (const body of [
      reportBody({ problem: 'made_up' }),
      reportBody({ when: '' }),
      reportBody({ message: ' ' }),
      reportBody({ deviceModel: 'x'.repeat(81) }),
      { ...reportBody(), requestId: 'not-a-uuid' },
    ]) {
      expect((await report(paid, body)).ok).toBe(false)
    }
    await expect(db.query(`update support.tickets set report = '{"source":"customer_report","problem":"other","when":"normal_usage","extra":1}'::jsonb where category = 'technical'`)).rejects.toThrow()
  })

  it('stores a screenshot privately, checks its type, and returns it only to the owner and an admin', async () => {
    const created = await report(trial, reportBody({ problem: 'device_warmth', when: 'while_scanning' }), png, 'image/png')
    expect(created.ok).toBe(true)
    const meta = created.ticket.attachment
    expect(meta).toMatchObject({ contentType: 'image/png', byteSize: Buffer.from(png, 'base64').length })
    expect(JSON.stringify(created)).not.toContain(png)
    await age(created.ticket.id, 10)
    // Lists carry the id, type and size, never the image.
    const list = await command('customer', trial, 'list')
    expect(JSON.stringify(list)).not.toContain(png.slice(0, 40))
    expect(list.tickets.find((ticket) => ticket.id === created.ticket.id).attachment.id).toBe(meta.id)
    const adminList = await command('admin', admin, 'list')
    expect(JSON.stringify(adminList)).not.toContain(png.slice(0, 40))
    // Reading it: owner and admin only.
    const own = (await db.query('select support.customer_attachment($1,$2) as r', [trial, meta.id])).rows[0].r
    expect(own).toEqual({ ok: true, contentType: 'image/png', data: png })
    expect((await db.query('select support.customer_attachment($1,$2) as r', [free, meta.id])).rows[0].r).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect((await db.query('select support.admin_attachment($1,$2) as r', [admin, meta.id])).rows[0].r).toMatchObject({ ok: true, data: png })
    expect((await db.query('select support.admin_attachment($1,$2) as r', [free, meta.id])).rows[0].r).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    // A file that is not the type it claims is refused, and no ticket is left behind.
    const before = (await db.query('select count(*)::int as n from support.tickets')).rows[0].n
    const forged = await report(expired, reportBody(), Buffer.from('<svg>not an image</svg>').toString('base64'), 'image/png')
    expect(forged).toMatchObject({ ok: false, code: 'INVALID_REQUEST' })
    expect((await report(expired, reportBody(), png, 'image/gif')).ok).toBe(false)
    expect((await db.query('select count(*)::int as n from support.tickets')).rows[0].n).toBe(before)
  })

  it('deletes the screenshot with its ticket and with the account', async () => {
    const created = await report(other, reportBody({ problem: 'battery_drain', when: 'normal_usage' }), png, 'image/png')
    const count = async () => (await db.query('select count(*)::int as n from support.ticket_attachments where ticket_id = $1', [created.ticket.id])).rows[0].n
    expect(await count()).toBe(1)
    await db.query('delete from support.tickets where id = $1', [created.ticket.id])
    expect(await count()).toBe(0)
    await db.query(`insert into auth.users values ('10000000-0000-4000-8000-000000000099')`)
    const gone = await report('10000000-0000-4000-8000-000000000099', reportBody(), png, 'image/png')
    expect(gone.ok).toBe(true)
    await db.query(`delete from auth.users where id = '10000000-0000-4000-8000-000000000099'`)
    expect((await db.query('select count(*)::int as n from support.ticket_attachments where user_id = $1', ['10000000-0000-4000-8000-000000000099'])).rows[0].n).toBe(0)
  })

  it('puts technical requests in order of priority and age, whatever the customer pays', async () => {
    const list = await command('admin', admin, 'list')
    const technical = list.queues.technical.tickets
    expect(technical.length).toBeGreaterThan(0)
    const ranks = technical.map((ticket) => ({ high: 0, normal: 1, low: 2 })[ticket.priority])
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    for (let i = 1; i < technical.length; i += 1) {
      if (technical[i].priority === technical[i - 1].priority) {
        expect(new Date(technical[i].created_at) >= new Date(technical[i - 1].created_at)).toBe(true)
      }
    }
    // The oldest high-priority technical request is next, even from a free customer.
    const oldestHigh = technical.find((ticket) => ticket.priority === 'high')
    expect(list.next).toMatchObject({ id: oldestHigh.id, lane: 'technical' })
    // Technical requests are not in the paid/free lanes.
    expect([...list.queues.paid.tickets, ...list.queues.free.tickets].some((ticket) => ticket.category === 'technical')).toBe(false)
    expect(list.waiting.technical).toBe(technical.length)
  })

  it('keeps the paid/free 3:1 rule for other requests', async () => {
    await db.query(`update support.tickets set status = 'resolved' where category = 'technical'`)
    await db.query('update support.queue_turn set paid_since_free = 0')
    const freeOne = await command('customer', free, 'create', { requestId: randomUUID(), category: 'billing', message: 'Free billing' })
    await age(freeOne.ticket.id, 120)
    const paidOne = await command('customer', paid, 'create', { requestId: randomUUID(), category: 'billing', message: 'Paid billing' })
    await age(paidOne.ticket.id, 5)
    const list = await command('admin', admin, 'list')
    // Paid first while fewer than three paid requests have been answered in a row.
    expect(list.next.lane).toBe('paid')
    await db.query('update support.queue_turn set paid_since_free = 3')
    expect((await command('admin', admin, 'list')).next.lane).toBe('free')
    // Answering a technical request does not use a turn.
    await db.query(`update support.tickets set status = 'open' where category = 'technical' and id = (select id from support.tickets where category = 'technical' limit 1)`)
    await db.query(`update support.tickets set status = 'answered' where category = 'technical' and status = 'open'`)
    expect((await db.query('select paid_since_free from support.queue_turn')).rows[0].paid_since_free).toBe(3)
  })
})
