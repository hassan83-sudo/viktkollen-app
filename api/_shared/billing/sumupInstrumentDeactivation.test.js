import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { accountDeletionRouteInternals } from '../../account-deletion/index.js'
import { createSumUpHttpTransport } from './providers/sumup.js'
import { deactivateSumUpInstrumentsForUser } from './sumupInstrumentDeactivation.js'
import { sumUpCustomerIdForUser } from './sumupRecurring.js'

const USER_ID = '11111111-2222-3333-4444-555555555555'
const CUSTOMER_ID = 'vk11111111222233334444555555555555'

function billingClient({ rows = [{ subscription_id: 'sub-1' }], error = null } = {}) {
  const query = {
    eq: vi.fn(() => query),
    limit: vi.fn(async () => ({ data: rows, error })),
    select: vi.fn(() => query),
  }
  const from = vi.fn(() => query)
  return { from, query, schema: vi.fn(() => ({ from })) }
}

function sumUp({ instruments = [], listError = null, deactivateError = null } = {}) {
  return {
    deactivatePaymentInstrument: vi.fn(async () => {
      if (deactivateError) throw deactivateError
      return null
    }),
    listPaymentInstruments: vi.fn(async () => {
      if (listError) throw listError
      return instruments
    }),
  }
}

function httpError(status) {
  const error = new Error('sumup_http_failed')
  error.status = status
  return error
}

describe('deactivateSumUpInstrumentsForUser', () => {
  it('deactivates every active saved card for the user\'s SumUp customer', async () => {
    const transport = sumUp({ instruments: [
      { active: true, token: 'tok-active-1' },
      { active: false, token: 'tok-inactive' },
      { token: 'tok-active-2' },
    ] })
    const result = await deactivateSumUpInstrumentsForUser({ client: billingClient(), env: {}, transport, userId: USER_ID })

    expect(result).toEqual({ deactivated: 2, ok: true })
    expect(transport.listPaymentInstruments).toHaveBeenCalledWith(CUSTOMER_ID)
    expect(transport.deactivatePaymentInstrument).toHaveBeenCalledTimes(2)
    expect(transport.deactivatePaymentInstrument).toHaveBeenCalledWith(CUSTOMER_ID, 'tok-active-1')
    expect(transport.deactivatePaymentInstrument).toHaveBeenCalledWith(CUSTOMER_ID, 'tok-active-2')
  })

  it('always asks SumUp, also when no subscription row exists any more', async () => {
    const transport = sumUp({ instruments: [{ active: true, token: 'tok-left-behind' }] })
    const client = billingClient({ rows: [] })
    const result = await deactivateSumUpInstrumentsForUser({ client, env: {}, transport, userId: USER_ID })

    expect(result).toEqual({ deactivated: 1, ok: true })
    expect(transport.listPaymentInstruments).toHaveBeenCalledWith(CUSTOMER_ID)
    expect(transport.deactivatePaymentInstrument).toHaveBeenCalledWith(CUSTOMER_ID, 'tok-left-behind')
    expect(client.schema).not.toHaveBeenCalled()
  })

  it('uses the existing SumUp customer id for the user', async () => {
    const transport = sumUp()
    await deactivateSumUpInstrumentsForUser({ env: {}, transport, userId: USER_ID })
    expect(transport.listPaymentInstruments).toHaveBeenCalledWith(sumUpCustomerIdForUser(USER_ID))
    expect(sumUpCustomerIdForUser(USER_ID)).toBe(CUSTOMER_ID)
  })

  it('fails closed on a response that is not SumUp\'s documented top-level array', async () => {
    for (const instruments of [{ items: [{ token: 'tok-1' }] }, null, 'x', [{ active: true }], [{ token: 'bad token/../' }], [null]]) {
      const transport = sumUp({ instruments })
      const result = await deactivateSumUpInstrumentsForUser({ env: {}, transport, userId: USER_ID })
      expect(result).toMatchObject({ code: 'sumup_unexpected_response', ok: false })
      expect(transport.deactivatePaymentInstrument).not.toHaveBeenCalled()
    }
  })

  it('accepts an empty array as no saved cards', async () => {
    const result = await deactivateSumUpInstrumentsForUser({ env: {}, transport: sumUp({ instruments: [] }), userId: USER_ID })
    expect(result).toEqual({ deactivated: 0, ok: true })
  })

  it('treats an unknown SumUp customer and an already removed card as done', async () => {
    const missingCustomer = await deactivateSumUpInstrumentsForUser({
      client: billingClient(), env: {}, transport: sumUp({ listError: httpError(404) }), userId: USER_ID,
    })
    expect(missingCustomer).toMatchObject({ ok: true, skipped: 'customer_not_found' })

    const removed = await deactivateSumUpInstrumentsForUser({
      client: billingClient(), env: {}, transport: sumUp({ deactivateError: httpError(404), instruments: [{ token: 'tok-1' }] }), userId: USER_ID,
    })
    expect(removed).toEqual({ deactivated: 0, ok: true })
  })

  it('fails closed when a card may still be active', async () => {
    const listFailed = await deactivateSumUpInstrumentsForUser({
      client: billingClient(), env: {}, transport: sumUp({ listError: httpError(503) }), userId: USER_ID,
    })
    expect(listFailed).toEqual({ code: 'sumup_list_failed', ok: false })

    const deactivateFailed = await deactivateSumUpInstrumentsForUser({
      client: billingClient(), env: {}, transport: sumUp({ deactivateError: httpError(500), instruments: [{ token: 'tok-1' }] }), userId: USER_ID,
    })
    expect(deactivateFailed).toMatchObject({ code: 'sumup_deactivate_failed', ok: false })

    const notConfigured = await deactivateSumUpInstrumentsForUser({ env: {}, userId: USER_ID })
    expect(notConfigured).toEqual({ code: 'sumup_not_configured', ok: false })
  })
})

describe('SumUp transport deactivatePaymentInstrument', () => {
  it('sends DELETE to the payment instrument and accepts 204 No Content', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 204, json: async () => { throw new Error('no body') } }))
    const transport = createSumUpHttpTransport({ apiKey: 'key', fetchImpl })

    await expect(transport.deactivatePaymentInstrument(CUSTOMER_ID, 'tok-1')).resolves.toEqual(null)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(`https://api.sumup.com/v0.1/customers/${CUSTOMER_ID}/payment-instruments/tok-1`)
    expect(init.method).toBe('DELETE')
  })

  it('exposes the HTTP status on failures and rejects malformed tokens before calling SumUp', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 404 }))
    const transport = createSumUpHttpTransport({ apiKey: 'key', fetchImpl })

    let failure = null
    try {
      await transport.deactivatePaymentInstrument(CUSTOMER_ID, 'tok-1')
    } catch (error) {
      failure = error
    }
    expect(failure?.status).toBe(404)

    let invalid = null
    try {
      await transport.deactivatePaymentInstrument(CUSTOMER_ID, '../me')
    } catch (error) {
      invalid = error
    }
    expect(invalid?.code).toBe('INVALID_PROVIDER_EVENT')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('account deletion stops before the purge when SumUp cards cannot be deactivated', () => {
  it('keeps the barrier, skips the purge and reports the SumUp step', async () => {
    const rpc = vi.fn(async () => ({ error: null }))
    const results = await accountDeletionRouteInternals.deleteRowsForUser({ rpc }, USER_ID, {
      deactivateInstruments: async () => ({ code: 'sumup_deactivate_failed', ok: false }),
    })

    expect(results).toEqual([{ area: 'billing', errorCode: 'sumup_deactivate_failed', ok: false, table: 'sumup_payment_instruments' }])
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('request_account_deletion', { p_user_id: USER_ID })
  })

  it('purges after the cards are deactivated', async () => {
    const rpc = vi.fn(async () => ({ error: null }))
    const deactivateInstruments = vi.fn(async () => ({ deactivated: 1, ok: true }))
    const results = await accountDeletionRouteInternals.deleteRowsForUser({ rpc }, USER_ID, { deactivateInstruments, env: {} })

    expect(results).toEqual([{ area: 'account', ok: true, table: 'purge_account_user_data' }])
    expect(deactivateInstruments).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['request_account_deletion', 'purge_account_user_data'])
  })
})

describe('accounting retention migration', () => {
  const sql = readFileSync(new URL('../../../supabase/migrations/20261219140000_billing_accounting_retention.sql', import.meta.url), 'utf8')

  it('deletes evidence only after the statutory periods and keeps EU scheme sales for ten years', () => {
    expect(sql).toMatch(/v_year - 7, 1, 1, 0, 0, 0, 'Europe\/Stockholm'/)
    expect(sql).toMatch(/v_year - 10, 1, 1, 0, 0, 0, 'Europe\/Stockholm'/)
    expect(sql).toMatch(/'EU_UNDER_THRESHOLD_SE_VAT'/)
    expect(sql).not.toMatch(/'EU_OSS'/)
  })

  it('is not callable by app roles and runs daily', () => {
    expect(sql).toMatch(/revoke all on function billing\.purge_expired_accounting_records\(timestamptz\) from public, anon, authenticated, service_role/)
    expect(sql).toMatch(/cron\.schedule\(\s*'viktkollen-purge-expired-accounting-records'/)
  })

  it('lets account deletion purge checkout_intents while withdrawals are retained', () => {
    expect(sql).toMatch(/drop constraint if exists contract_withdrawals_checkout_id_fkey/)
  })
})
