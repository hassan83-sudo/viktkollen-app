import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(new URL('../../supabase/migrations/20261219120000_billing_safe_account_deletion.sql', import.meta.url), 'utf8')

describe('safe billing account deletion migration', () => {
  it('creates a durable deletion barrier and checks it before renewal reservation', () => {
    expect(migration).toMatch(/create table if not exists billing\.account_deletion_requests/i)
    expect(migration).toMatch(/account_deletion_requested/i)
    expect(migration).toMatch(/billing\.account_deletion_requests d/i)
    expect(migration).toMatch(/create or replace function public\.request_account_deletion/i)
    expect(migration).toMatch(/on conflict \(checkout_reference\) do nothing/i)
  })

  it('keeps deletion pending while a renewal can still be charged', () => {
    expect(migration).toMatch(/a\.status in \('reserved', 'created', 'processing'\)/i)
    expect(migration).toMatch(/account_deletion_pending/i)
    expect(migration).toMatch(/delete from billing\.sumup_recurring_instruments/i)
    expect(migration).toMatch(/delete from billing\.sumup_renewal_attempts/i)
    expect(migration).toMatch(/delete from billing\.account_deletion_requests/i)
  })

  it('retains accounting and tax evidence while deleting operational billing data', () => {
    expect(migration).toMatch(/sale_records, sale_record_failures and customer_tax_residence are retained/i)
    expect(migration).not.toMatch(/delete from billing\.sale_records/i)
    expect(migration).not.toMatch(/delete from billing\.sale_record_failures/i)
    expect(migration).not.toMatch(/delete from billing\.contract_withdrawals/i)
  })
})
