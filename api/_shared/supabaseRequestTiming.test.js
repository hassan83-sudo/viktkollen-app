import { createServer } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { describeSupabasePath, noteSupabaseClientCreated, withSupabaseRequestTiming } from './supabaseRequestTiming.js'

let server
let base
beforeAll(async () => {
  server = createServer((req, res) => { res.writeHead(req.url.includes('missing') ? 404 : 200, { 'content-type': 'application/json' }); res.end('{}') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => server?.close())

describe('Supabase request timing (diagnostic only)', () => {
  it('names calls without query strings or ids', () => {
    expect(describeSupabasePath('/rest/v1/usage_events?select=*&event_id=eq.abc')).toBe('rest/usage_events')
    expect(describeSupabasePath('/rest/v1/rpc/reserve_quota')).toBe('rpc/reserve_quota')
    expect(describeSupabasePath('/auth/v1/user')).toBe('auth/user')
    expect(describeSupabasePath('/somewhere')).toBe('other')
  })

  it('records each matching HTTP call, connection reuse and client creations, and returns the result unchanged', async () => {
    let summary = null
    const result = await withSupabaseRequestTiming(async () => {
      noteSupabaseClientCreated(1.4)
      await (await fetch(`${base}/rest/v1/usage_events?event_id=eq.secret-id`)).text()
      await (await fetch(`${base}/rest/v1/rpc/missing_fn`, { method: 'POST', body: '{}' })).text()
      return 'unchanged'
    }, (value) => { summary = value }, { matchOrigin: () => true })
    expect(result).toBe('unchanged')
    expect(summary.callCount).toBe(2)
    expect(summary.calls.map((call) => [call.call, call.method, call.status])).toEqual([
      ['rest/usage_events', 'GET', 200],
      ['rpc/missing_fn', 'POST', 404],
    ])
    expect(summary.calls.every((call) => Number.isFinite(call.totalMs) && Number.isFinite(call.headersMs))).toBe(true)
    expect(summary.clientsCreated).toBe(1)
    expect(JSON.stringify(summary)).not.toContain('secret-id')
  })

  it('ignores calls to other hosts and never throws from the report', async () => {
    let summary = null
    await withSupabaseRequestTiming(async () => { await (await fetch(`${base}/rest/v1/x`)).text() }, (value) => { summary = value })
    expect(summary.callCount).toBe(0)
    await expect(withSupabaseRequestTiming(async () => 1, () => { throw new Error('report failed') })).resolves.toBe(1)
  })
})
