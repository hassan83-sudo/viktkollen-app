import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const admin = '10000000-0000-4000-8000-000000000013'
const user = '10000000-0000-4000-8000-000000000014'
const comment = [
  'Nature scan feedback',
  'Answer: No, incorrect',
  'Identification: Fox',
].join('\n')

let db

async function call(actor, action, body = {}) {
  const result = await db.query('select test_feedback.admin_command($1,$2,$3::jsonb) as result', [actor, action, JSON.stringify(body)])
  return result.rows[0].result
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text);
    create schema billing;
    create function billing.has_billing_admin(p_user uuid) returns boolean language sql as $$ select p_user = '${admin}'::uuid $$;
    insert into auth.users values('${admin}','admin@example.com'),('${user}','user@example.com');
  `)
  await db.exec(readFileSync(join(root, 'supabase/migrations/20261025090000_test_feedback.sql'), 'utf8'))
  await db.exec(readFileSync(join(root, 'supabase/migrations/20261222080000_test_feedback_admin_reporter_email.sql'), 'utf8'))
  await db.exec(`
    insert into test_feedback.reports (user_id, request_id, features, category, rating, comment, status, admin_note)
    values ('${user}', '${randomUUID()}', array['other']::text[], 'wrong_result', 'poor', '${comment.replaceAll("'", "''")}', 'open', 'keep me');
  `)
  await db.exec(readFileSync(join(root, 'supabase/migrations/20261228210000_test_feedback_review_outcome.sql'), 'utf8'))
})

afterAll(async () => {
  await db?.close()
})

describe('test_feedback review_outcome', () => {
  it('defaults existing reports to unreviewed without changing comment or status', async () => {
    const row = (await db.query('select comment, status, admin_note, review_outcome from test_feedback.reports')).rows[0]
    expect(row.review_outcome).toBe('unreviewed')
    expect(row.status).toBe('open')
    expect(row.admin_note).toBe('keep me')
    expect(row.comment).toContain('Answer: No, incorrect')
  })

  it('lets billing admin save review_outcome without rewriting customer feedback', async () => {
    const listed = await call(admin, 'list')
    const report = listed.reports[0]
    const updated = await call(admin, 'update', {
      reportId: report.id,
      status: report.status,
      adminNote: report.admin_note,
      version: report.version,
      reviewOutcome: 'confirmed_ai_error',
    })
    expect(updated.ok).toBe(true)
    expect(updated.report.review_outcome).toBe('confirmed_ai_error')
    expect(updated.report.status).toBe('open')
    expect(updated.report.comment).toBe(comment)
    expect(updated.report.admin_note).toBe('keep me')
    expect(await call(user, 'update', {
      reportId: report.id,
      status: 'resolved',
      adminNote: 'hack',
      version: updated.report.version,
      reviewOutcome: 'actioned',
    })).toMatchObject({ ok: false, code: 'FORBIDDEN' })
  })
})
