// billing.checkout_intents purchase list: the real table definition, RLS and
// revoke from 20260926170000, then the column-level grant, in PGlite.
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let db
const customer = '40000000-0000-4000-8000-000000000001'
const other = '40000000-0000-4000-8000-000000000002'
const migration = (file) => readFileSync(new URL(`./migrations/${file}`, import.meta.url), 'utf8')
// The query listConsumedPurchases sends through PostgREST.
const purchaseList = `select checkout_id, consumed_at from billing.checkout_intents
  where user_id = $1 and status = 'consumed' and plan_id <> 'plan.free' order by consumed_at desc`

async function as(role, sql, params = []) {
  await db.exec(`set role ${role}`)
  try { return await db.query(sql, params) } finally { await db.exec('reset role') }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema billing;
    grant usage on schema billing to anon, authenticated, service_role;
    create table billing.plans(plan_id text primary key);
    insert into billing.plans values ('plan.free'), ('premium');
  `)
  // Table, indexes, RLS, revoke and the deny-all policy, exactly as in Production.
  const original = migration('20260926170000_billing_checkout_activation.sql')
  await db.exec(original.slice(0, original.indexOf('create or replace function billing.guard_checkout_intent_row')))
  await db.exec(`alter table billing.checkout_intents add column provider_hosted_url text not null default ''`)
  await db.exec(`
    insert into billing.checkout_intents(checkout_id, user_id, plan_id, provider, provider_checkout_ref, provider_event_id, status, subscription_id, expires_at, consumed_at) values
      ('chk_1', '${customer}', 'premium', 'sumup', 'ref-1', 'evt-1', 'consumed', 'sub-1', now() + interval '1 day', now() - interval '2 days'),
      ('chk_2', '${customer}', 'premium', 'sumup', 'ref-2', 'evt-2', 'consumed', 'sub-1', now() + interval '1 day', now() - interval '1 day'),
      ('chk_3', '${customer}', 'premium', 'sumup', '', '', 'pending', null, now() + interval '1 day', null),
      ('chk_4', '${other}', 'premium', 'sumup', 'ref-4', 'evt-4', 'consumed', 'sub-4', now() + interval '1 day', now());
  `)
}, 60000)
afterAll(async () => { await db?.close() })

describe('checkout_intents purchase list for service_role', () => {
  it('reproduces the production error before the grant', async () => {
    await expect(as('service_role', purchaseList, [customer])).rejects.toThrow('permission denied for table checkout_intents')
  })

  it("lets the server list one customer's completed purchases after the grant", async () => {
    await db.exec(migration('20261230200000_checkout_intents_purchase_list_read.sql'))
    const { rows } = await as('service_role', purchaseList, [customer])
    expect(rows.map((row) => row.checkout_id)).toEqual(['chk_2', 'chk_1'])
  })

  it('keeps every other column and every write closed to service_role', async () => {
    for (const column of ['provider', 'provider_checkout_ref', 'provider_price_ref', 'provider_event_id', 'subscription_id', 'expires_at', 'created_at', 'updated_at', 'provider_hosted_url']) {
      await expect(as('service_role', `select ${column} from billing.checkout_intents limit 1`), column).rejects.toThrow('permission denied')
    }
    await expect(as('service_role', 'select * from billing.checkout_intents')).rejects.toThrow('permission denied')
    await expect(as('service_role', `update billing.checkout_intents set status = 'cancelled' where checkout_id = 'chk_3'`)).rejects.toThrow('permission denied')
    await expect(as('service_role', `delete from billing.checkout_intents where checkout_id = 'chk_3'`)).rejects.toThrow('permission denied')
    await expect(as('service_role', `insert into billing.checkout_intents(checkout_id, user_id, plan_id, provider, expires_at) values ('x', '${customer}', 'premium', 'sumup', now())`)).rejects.toThrow('permission denied')
  })

  it('gives anon and authenticated nothing and keeps RLS and the deny-all policy', async () => {
    for (const role of ['anon', 'authenticated']) {
      await expect(as(role, purchaseList, [customer]), role).rejects.toThrow('permission denied')
    }
    const { rows: [table] } = await db.query(`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'billing.checkout_intents'::regclass`)
    expect(table).toEqual({ relrowsecurity: true, relforcerowsecurity: true })
    const { rows: policies } = await db.query(`select polname, polpermissive from pg_policy where polrelid = 'billing.checkout_intents'::regclass`)
    expect(policies).toEqual([{ polname: 'checkout_intents_deny_all', polpermissive: false }])
    const { rows: grants } = await db.query(`select grantee, privilege_type, column_name from information_schema.column_privileges
      where table_schema = 'billing' and table_name = 'checkout_intents' and grantee in ('anon','authenticated','service_role') order by column_name`)
    expect(grants).toEqual(['checkout_id', 'consumed_at', 'plan_id', 'status', 'user_id']
      .map((column_name) => ({ grantee: 'service_role', privilege_type: 'SELECT', column_name })))
  })
})
