import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_NOTICE_TO,
  accountNoticeMessage,
  dailyReportMessage,
  handleAccountNotices,
  runAccountNotices,
  stockholmClock,
} from './accountNotices.js'

const env = { RESEND_API_KEY: 'test-key', BILLING_WITHDRAWAL_FROM: 'InfoOnTheGo <noreply@appsonthego.se>', CRON_SECRET: 'x'.repeat(32) }

function memoryStore() {
  const keys = new Set()
  return {
    keys,
    async claim(key) { if (keys.has(key)) return false; keys.add(key); return true },
    async release(key) { keys.delete(key) },
  }
}

function clientWith({ events = [], report = { day: '2026-12-24' } } = {}) {
  const calls = []
  return {
    calls,
    schema: () => ({
      rpc: async (fn, args) => {
        calls.push([fn, args])
        if (fn === 'account_notice_candidates') return { data: events, error: null }
        if (fn === 'admin_daily_report') return { data: report, error: null }
        return { data: null, error: { message: 'unknown' } }
      },
    }),
  }
}

function sender(ok = true) {
  const mails = []
  const send = async (url, init) => { mails.push({ url, init, body: JSON.parse(init.body) }); return { ok } }
  return { mails, send }
}

const confirmed = {
  notice_key: 'account_confirmed:6f1b9680-afd0-42b4-a965-571484b34c82',
  kind: 'account_confirmed',
  user_id: '6f1b9680-afd0-42b4-a965-571484b34c82',
  occurred_at: '2026-12-24T15:56:41Z',
  country: 'SE',
  locale: 'en',
  account_kind: 'customer',
}
const trial = { ...confirmed, notice_key: 'trial_started:6f1b9680-afd0-42b4-a965-571484b34c82', kind: 'trial_started', ends_at: '2027-01-23T15:56:41Z' }

describe('mejlnotiser till support', () => {
  it('skickar en notis per bekräftat konto och aktiverad gratisperiod till support', async () => {
    const { mails, send } = sender()
    const result = await runAccountNotices({ client: clientWith({ events: [confirmed, trial] }), env, now: new Date('2026-12-24T16:00:00Z'), send, store: memoryStore() })
    expect(result).toMatchObject({ ok: true, sent: 2, failed: 0, dailyReport: 'not_due' })
    expect(mails.map((mail) => mail.body.to)).toEqual([[ACCOUNT_NOTICE_TO], [ACCOUNT_NOTICE_TO]])
    expect(mails.map((mail) => mail.body.subject)).toEqual(['InfoOnTheGo – New account confirmed', 'InfoOnTheGo – Free trial activated'])
    expect(mails[0].init.headers['Idempotency-Key']).toBe(`account-notice-${confirmed.notice_key}`)
  })

  it('skickar aldrig samma notis två gånger', async () => {
    const store = memoryStore()
    const { mails, send } = sender()
    const client = clientWith({ events: [confirmed] })
    await runAccountNotices({ client, env, now: new Date('2026-12-24T16:00:00Z'), send, store })
    const again = await runAccountNotices({ client, env, now: new Date('2026-12-24T16:05:00Z'), send, store })
    expect(mails).toHaveLength(1)
    expect(again).toMatchObject({ sent: 0, skipped: 1 })
  })

  it('släpper notisen om mejlet misslyckas så att nästa körning försöker igen', async () => {
    const store = memoryStore()
    const failing = sender(false)
    const first = await runAccountNotices({ client: clientWith({ events: [confirmed] }), env, now: new Date('2026-12-24T16:00:00Z'), send: failing.send, store })
    expect(first).toMatchObject({ sent: 0, failed: 1 })
    expect(store.keys.size).toBe(0)
    const working = sender(true)
    const second = await runAccountNotices({ client: clientWith({ events: [confirmed] }), env, now: new Date('2026-12-24T16:05:00Z'), send: working.send, store })
    expect(second).toMatchObject({ sent: 1 })
  })

  it('markerar test- och adminkonton och innehåller ingen mejladress', () => {
    const message = accountNoticeMessage({ ...confirmed, account_kind: 'test', country: 'UNKNOWN', locale: '' })
    expect(message.subject).toBe('InfoOnTheGo – New account confirmed (test account)')
    expect(message.text).toContain('Account type: Test account')
    expect(message.text).toContain('Country: Unknown')
    expect(message.text).not.toMatch(/@/)
    expect(accountNoticeMessage(trial).text).toContain('Trial ends: 2027-01-23 16:56 (Stockholm)')
  })

  it('kräver mejlkonfiguration och databas', async () => {
    await expect(runAccountNotices({ client: clientWith(), env: {}, send: sender().send })).resolves.toMatchObject({ ok: false, code: 'MAIL_NOT_CONFIGURED' })
    await expect(runAccountNotices({ client: null, env, send: sender().send })).resolves.toMatchObject({ ok: false, code: 'ADMIN_STORE_UNAVAILABLE' })
  })
})

describe('daglig sammanställning kl. 21.00', () => {
  it('räknar svensk tid både vinter och sommar', () => {
    expect(stockholmClock(new Date('2026-12-24T19:59:00Z'))).toMatchObject({ date: '2026-12-24', hour: 20 })
    expect(stockholmClock(new Date('2026-12-24T20:00:00Z'))).toMatchObject({ date: '2026-12-24', hour: 21 })
    expect(stockholmClock(new Date('2027-07-01T19:00:00Z'))).toMatchObject({ date: '2027-07-01', hour: 21 })
    expect(stockholmClock(new Date('2026-12-24T23:30:00Z'))).toMatchObject({ date: '2026-12-25', hour: 0 })
  })

  it('skickas inte före 21.00 och bara en gång per dag', async () => {
    const store = memoryStore()
    const { mails, send } = sender()
    const client = clientWith({ report: { day: '2026-12-24', new_users: { customers: 2, all: 3 } } })
    const before = await runAccountNotices({ client, env, now: new Date('2026-12-24T19:55:00Z'), send, store })
    expect(before.dailyReport).toBe('not_due')
    const at21 = await runAccountNotices({ client, env, now: new Date('2026-12-24T20:00:00Z'), send, store })
    const at2105 = await runAccountNotices({ client, env, now: new Date('2026-12-24T20:05:00Z'), send, store })
    expect([at21.dailyReport, at2105.dailyReport]).toEqual(['sent', 'skipped'])
    expect(mails).toHaveLength(1)
    expect(mails[0].body.subject).toBe('InfoOnTheGo – Daily summary 2026-12-24')
    expect(client.calls.find(([fn]) => fn === 'admin_daily_report')[1]).toEqual({ p_day: '2026-12-24' })
  })

  it('visar dagens siffror med test/admin separat', () => {
    const { text } = dailyReportMessage({
      day: '2026-12-24',
      new_users: { customers: 2, all: 3 },
      confirmed: { customers: 1, all: 1 },
      trial_activations: { customers: 1, all: 2 },
      payments: { customers: 0, all: 0 },
      paying_active: { customers: 4, all: 5 },
      scans: { free: { customers: 10, all: 30 }, paid: { customers: 5, all: 5 } },
    })
    expect(text).toContain('New users: 2 (incl. test/admin: 3)')
    expect(text).toContain('Accounts confirmed: 1')
    expect(text).toContain('Free trials activated: 1 (incl. test/admin: 2)')
    expect(text).toContain('Active paying customers: 4 (incl. test/admin: 5)')
    expect(text).toContain('Scans completed (free): 10 (incl. test/admin: 30)')
    expect(text).toContain('Scans completed (paid): 5')
    expect(text).not.toContain('without quota')
  })

  it('visar skanningar utan kvot- och plandata separat', () => {
    const { text } = dailyReportMessage({ day: '2026-12-24', scans: { free: { customers: 1, all: 1 }, paid: { customers: 0, all: 0 }, unclassified: { customers: 0, all: 3 } } })
    expect(text).toContain('Scans without quota or plan data: 0 (incl. test/admin: 3)')
    expect(text).toContain('quota reservation')
  })
})

describe('schemalagd körning', () => {
  function responseStub() {
    return { body: null, headers: {}, statusCode: 0, setHeader(n, v) { this.headers[n] = v }, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
  }

  it('kräver CRON_SECRET', async () => {
    let runs = 0
    const response = responseStub()
    await handleAccountNotices({ method: 'POST', headers: { authorization: 'Bearer wrong' } }, response, { env, run: async () => { runs += 1; return { ok: true } } })
    expect(response.statusCode).toBe(401)
    expect(runs).toBe(0)
  })

  it('kör med rätt hemlighet', async () => {
    const response = responseStub()
    await handleAccountNotices({ method: 'POST', headers: { authorization: `Bearer ${env.CRON_SECRET}` } }, response, {
      env,
      run: async () => ({ ok: true, sent: 1, skipped: 0, failed: 0, dailyReport: 'not_due' }),
    })
    expect(response.statusCode).toBe(200)
    expect(response.body).toMatchObject({ ok: true, sent: 1, dailyReport: 'not_due' })
  })
})
