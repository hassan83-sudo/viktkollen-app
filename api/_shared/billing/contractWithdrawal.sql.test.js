import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

it('isolates purchases and preserves a single original receipt across repeated declarations', async () => {
  const db = new PGlite()
  const a = '00000000-0000-0000-0000-000000000001'
  const b = '00000000-0000-0000-0000-000000000002'
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema billing;
      create table billing.checkout_intents (
        checkout_id text primary key, user_id uuid, plan_id text, status text, consumed_at timestamptz
      );
      insert into billing.checkout_intents values
        ('recurring','${a}','plan.paid','consumed',now()),
        ('one-time','${a}','plan.paid','consumed',now()),
        ('pending','${a}','plan.paid','pending',null),
        ('trial','${a}','plan.free','consumed',now()),
        ('foreign','${b}','plan.paid','consumed',now());
    `)
    await db.exec(readFileSync(new URL('../../../supabase/migrations/20261214100000_billing_contract_withdrawals.sql', import.meta.url), 'utf8'))
    const { rows } = await db.query('select checkout_id from billing.list_withdrawable_contracts($1) order by checkout_id', [a])
    expect(rows.map((x) => x.checkout_id)).toEqual(['one-time', 'recurring'])
    const submit = (checkout, name) => db.query(
      'select * from billing.receive_contract_withdrawal($1,$2,$3,$4,$5)',
      [a, checkout, name, 'test@example.com', 'sv'],
    )
    expect((await submit('foreign', 'Test')).rows).toEqual([])
    expect((await submit('pending', 'Test')).rows).toEqual([])
    const first = (await submit('recurring', 'Test')).rows[0]
    expect((await submit('recurring', 'Changed')).rows[0]).toEqual(first)
    expect((await submit('one-time', 'Test')).rows[0].id).not.toEqual(first.id)
    expect((await db.query("select has_function_privilege('authenticated', 'billing.receive_contract_withdrawal(uuid,text,text,text,text)', 'EXECUTE') as allowed")).rows[0].allowed).toBe(false)
  } finally {
    await db.close()
  }
}, 30000)
