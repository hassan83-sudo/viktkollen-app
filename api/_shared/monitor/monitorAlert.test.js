import { afterEach, describe, expect, it, vi } from 'vitest'
import { MONITOR_ALERT_TO } from '../../../src/services/bugMonitor/monitorContract.js'
import {
  monitorAlertEmail,
  monitorAlertIdempotencyKey,
  resetMonitorAlertsForTests,
  sendConfirmedMonitorAlert,
} from './monitorAlert.js'

const env = {
  MONITOR_ALERT_FROM: 'alerts@appsonthego.se',
  RESEND_API_KEY: 're_test_key',
}

afterEach(() => {
  resetMonitorAlertsForTests()
})

describe('monitor alerts', () => {
  it('addresses both operators and never includes customer fields', () => {
    const email = monitorAlertEmail({
      classification: 'confirmed',
      email: 'person@example.com',
      feature: 'app',
      fingerprint: 'render-abcd1234',
      kind: 'bug',
      password: 'hunter2',
      severity: 'high',
      token: 'secret',
    })
    expect(MONITOR_ALERT_TO).toEqual(['support@appsonthego.se', 'hassan83@live.se'])
    expect(JSON.stringify(email)).not.toMatch(/person@example|hunter2|secret/)
    expect(email.subject).toMatch(/Allvarlig/)
  })

  it('sends once per fingerprint per hour and retries after a failed provider call', async () => {
    const now = new Date('2026-12-28T12:00:00.000Z')
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'msg-1' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'msg-2' }) })

    const input = {
      classification: 'confirmed',
      feature: 'app',
      fingerprint: 'render-abcd1234',
      kind: 'bug',
      severity: 'high',
    }
    expect(await sendConfirmedMonitorAlert(input, { env, fetchImpl, now })).toEqual({ ok: false, skipped: 'resend_failed' })
    expect(await sendConfirmedMonitorAlert(input, { env, fetchImpl, now })).toMatchObject({ ok: true, messageId: 'msg-1', to: MONITOR_ALERT_TO })
    expect(await sendConfirmedMonitorAlert(input, { env, fetchImpl, now })).toMatchObject({ ok: true, skipped: 'cooldown' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const body = JSON.parse(fetchImpl.mock.calls[1][1].body)
    expect(body.to).toEqual(MONITOR_ALERT_TO)
    expect(JSON.stringify(body)).not.toMatch(/hunter2|person@|secret-token/)
    expect(fetchImpl.mock.calls[1][1].headers['Idempotency-Key']).toBe(
      monitorAlertIdempotencyKey({ kind: 'bug', fingerprint: 'render-abcd1234', now }),
    )
  })

  it('reuses the same Resend idempotency key across serverless instances', async () => {
    const now = new Date('2026-12-28T12:59:00.000Z')
    const input = {
      classification: 'confirmed',
      feature: 'app',
      fingerprint: 'render-abcd1234',
      kind: 'bug',
      severity: 'high',
    }
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'msg-shared' }) })
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ id: 'msg-shared' }) })

    expect(await sendConfirmedMonitorAlert(input, { env, fetchImpl, now })).toMatchObject({ ok: true, messageId: 'msg-shared' })
    resetMonitorAlertsForTests()
    expect(await sendConfirmedMonitorAlert(input, { env, fetchImpl, now })).toMatchObject({ ok: true, messageId: 'msg-shared' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const keys = fetchImpl.mock.calls.map((call) => call[1].headers['Idempotency-Key'])
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).toBe(monitorAlertIdempotencyKey({ kind: 'bug', fingerprint: 'render-abcd1234', now }))
  })

  it('does not email suspected or medium events', async () => {
    const fetchImpl = vi.fn()
    expect(await sendConfirmedMonitorAlert({
      classification: 'suspected',
      fingerprint: 'resource-cam',
      severity: 'high',
    }, { env, fetchImpl })).toMatchObject({ skipped: 'not_confirmed' })
    expect(await sendConfirmedMonitorAlert({
      classification: 'confirmed',
      fingerprint: 'network-slow',
      severity: 'medium',
    }, { env, fetchImpl })).toMatchObject({ skipped: 'below_threshold' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
