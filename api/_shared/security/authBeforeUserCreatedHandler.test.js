import { Readable } from 'node:stream'
import { Webhook } from 'standardwebhooks'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import handler, { AUTH_HOOK_CUSTOMER_MESSAGE, AUTH_HOOK_UNAVAILABLE_MESSAGE } from './authBeforeUserCreatedHandler.js'
import { parseHookSecrets, readRawBody, verifyAuthHook } from './authHookSignature.js'
import * as disposable from './disposableEmail.js'
import {
  authHookReceipt,
  authHookTelemetryEnabled,
  recordAuthHookOutcome,
  setSecurityWaitUntilForTests,
} from './securityEventStore.js'

const SECRET = `whsec_${Buffer.alloc(32, 7).toString('base64')}`
const OLD_SECRET = `whsec_${Buffer.alloc(32, 9).toString('base64')}`
const OTHER_SECRET = `whsec_${Buffer.alloc(32, 3).toString('base64')}`

function createResponse() {
  return {
    headers: {},
    payload: null,
    statusCode: 200,
    json(payload) {
      this.headers['content-type'] = 'application/json'
      this.payload = payload
      return this
    },
    setHeader(name, value) {
      this.headers[name] = value
      return this
    },
    status(code) {
      this.statusCode = code
      return this
    },
  }
}

function hookBody(email) {
  return JSON.stringify({
    metadata: { ip_address: '203.0.113.9', name: 'before-user-created', time: new Date().toISOString(), uuid: 'meta-1' },
    user: { app_metadata: { provider: 'email', providers: ['email'] }, email, id: 'user-1' },
  })
}

function signedRequest({ body, id = 'msg_1', secret = SECRET, timestamp = new Date(), headers = {} } = {}) {
  const request = Readable.from([Buffer.from(body)])
  request.method = 'POST'
  request.headers = {
    'content-type': 'application/json',
    'webhook-id': id,
    'webhook-signature': new Webhook(secret).sign(id, timestamp, body),
    'webhook-timestamp': String(Math.floor(timestamp.getTime() / 1000)),
    ...headers,
  }
  return request
}

async function invoke(request) {
  const response = createResponse()
  await handler(request, response)
  return response
}

describe('Auth before-user-created hook (Standard Webhooks)', () => {
  let warn
  let pending

  beforeEach(() => {
    process.env.AUTH_HOOK_SECRET = `v1,${SECRET}`
    delete process.env.AUTH_HOOK_TELEMETRY_PROJECT_REF
    pending = []
    setSecurityWaitUntilForTests((promise) => pending.push(promise))
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    delete process.env.AUTH_HOOK_SECRET
    setSecurityWaitUntilForTests(null)
    vi.restoreAllMocks()
  })

  it('rejects a correctly signed disposable signup with the customer message and no email echo', async () => {
    const response = await invoke(signedRequest({ body: hookBody('temp@mailinator.com') }))
    expect(response.statusCode).toBe(400)
    expect(response.headers['content-type']).toBe('application/json')
    expect(response.payload).toEqual({ error: { http_code: 400, message: AUTH_HOOK_CUSTOMER_MESSAGE } })
    expect(JSON.stringify(response.payload)).not.toContain('mailinator')
  })

  it('allows Gmail, Outlook, Hotmail, Live, Yahoo, iCloud, Proton, custom and unknown domains', async () => {
    for (const email of ['a@gmail.com', 'a@outlook.com', 'a@hotmail.se', 'a@live.se', 'a@yahoo.com', 'a@icloud.com', 'a@proton.me', 'owner@appsonthego.se', 'a@company.example']) {
      const response = await invoke(signedRequest({ body: hookBody(email), id: `msg_${email}` }))
      expect(response.statusCode).toBe(200)
      expect(response.payload).toEqual({})
    }
  })

  it('allows a signup without email (phone or anonymous)', async () => {
    const body = JSON.stringify({ metadata: { name: 'before-user-created' }, user: { email: '', phone: '46700000000' } })
    expect((await invoke(signedRequest({ body }))).statusCode).toBe(200)
  })

  it('refuses unsigned calls, including the old Bearer form', async () => {
    const request = Readable.from([Buffer.from(hookBody('temp@mailinator.com'))])
    request.method = 'POST'
    request.headers = { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' }
    const response = await invoke(request)
    expect(response.statusCode).toBe(401)
    expect(response.payload).toEqual({ error: { http_code: 401, message: AUTH_HOOK_UNAVAILABLE_MESSAGE } })
  })

  it('refuses a wrong secret, a changed body and a stale timestamp', async () => {
    expect((await invoke(signedRequest({ body: hookBody('a@gmail.com'), secret: OTHER_SECRET }))).statusCode).toBe(401)

    const tampered = signedRequest({ body: hookBody('a@gmail.com') })
    const forged = Readable.from([Buffer.from(hookBody('a@gmail.co'))])
    Object.assign(forged, { headers: tampered.headers, method: 'POST' })
    expect((await invoke(forged)).statusCode).toBe(401)

    const stale = new Date(Date.now() - 10 * 60 * 1000)
    expect((await invoke(signedRequest({ body: hookBody('a@gmail.com'), timestamp: stale }))).statusCode).toBe(401)
  })

  it('refuses every call when no valid secret is configured, never allowing unsigned calls', async () => {
    for (const value of [undefined, '', 'v1,not-a-secret', 'hook-secret']) {
      if (value === undefined) delete process.env.AUTH_HOOK_SECRET
      else process.env.AUTH_HOOK_SECRET = value
      const response = await invoke(signedRequest({ body: hookBody('a@gmail.com') }))
      expect(response.statusCode).toBe(401)
    }
    expect(warn).toHaveBeenCalledWith('[auth-hook] refused', { reason: 'not_configured' })
  })

  it('accepts both the new and the old secret during rotation', async () => {
    process.env.AUTH_HOOK_SECRET = `v1,${SECRET}|v1,${OLD_SECRET}`
    expect((await invoke(signedRequest({ body: hookBody('a@gmail.com'), secret: OLD_SECRET }))).statusCode).toBe(200)
    expect((await invoke(signedRequest({ body: hookBody('a@gmail.com'), secret: SECRET }))).statusCode).toBe(200)
  })

  it('lets a verified signup through when the domain check fails unexpectedly', async () => {
    vi.spyOn(disposable, 'evaluateSignupEmail').mockImplementation(() => { throw new Error('boom') })
    const response = await invoke(signedRequest({ body: hookBody('temp@mailinator.com') }))
    expect(response.statusCode).toBe(200)
    expect(warn).toHaveBeenCalledWith('[auth-hook] check failed, signup allowed', { reason: 'evaluation_error' })
  })

  it('refuses bodies over the limit and other methods', async () => {
    const big = JSON.stringify({ pad: 'x'.repeat(70 * 1024), user: { email: 'a@gmail.com' } })
    expect((await invoke(signedRequest({ body: big }))).statusCode).toBe(401)
    const get = Readable.from([])
    Object.assign(get, { headers: {}, method: 'GET' })
    expect((await invoke(get)).statusCode).toBe(405)
  })

  it('never logs email, domain, IP, secret or payload', async () => {
    await invoke(signedRequest({ body: hookBody('temp@mailinator.com'), secret: OTHER_SECRET }))
    await invoke(signedRequest({ body: hookBody('temp@mailinator.com') }))
    const logged = JSON.stringify(warn.mock.calls)
    for (const fragment of ['mailinator', 'temp@', '203.0.113.9', SECRET.slice(6, 20), 'user-1']) {
      expect(logged).not.toContain(fragment)
    }
  })

  it('answers without waiting for the statistics write and hands it to waitUntil', async () => {
    const response = await invoke(signedRequest({ body: hookBody('temp@mailinator.com') }))
    expect(response.statusCode).toBe(400)
    expect(pending).toHaveLength(1)
    await expect(pending[0]).resolves.toBe(false)
  })

  it('records nothing for refused calls', async () => {
    await invoke(signedRequest({ body: hookBody('temp@mailinator.com'), secret: OTHER_SECRET }))
    expect(pending).toHaveLength(0)
  })
})

describe('Standard Webhooks helpers', () => {
  it('parses Supabase secrets and rotation lists and drops malformed values', () => {
    expect(parseHookSecrets(`v1,${SECRET}`)).toEqual([SECRET])
    expect(parseHookSecrets(` v1,${SECRET} | v1,${OLD_SECRET} `)).toEqual([SECRET, OLD_SECRET])
    expect(parseHookSecrets('Bearer x')).toEqual([])
    expect(parseHookSecrets(undefined)).toEqual([])
  })

  it('reads the raw bytes from the stream without touching the parsed body', async () => {
    const request = Readable.from([Buffer.from('{"a":'), Buffer.from('1}')])
    Object.defineProperty(request, 'body', { get() { throw new Error('body must not be read') } })
    expect((await readRawBody(request)).toString()).toBe('{"a":1}')
    expect(await readRawBody({})).toBeNull()
  })

  it('verifies the exact bytes: re-serialised JSON fails', () => {
    const body = '{"user": {"email": "a@gmail.com"}}'
    const id = 'msg_bytes'
    const now = new Date()
    const headers = { 'webhook-id': id, 'webhook-signature': new Webhook(SECRET).sign(id, now, body), 'webhook-timestamp': String(Math.floor(now.getTime() / 1000)) }
    expect(verifyAuthHook({ headers, rawBody: Buffer.from(body), secrets: [SECRET] })).toMatchObject({ ok: true, webhookId: id })
    expect(verifyAuthHook({ headers, rawBody: Buffer.from(JSON.stringify(JSON.parse(body))), secrets: [SECRET] })).toMatchObject({ ok: false, reason: 'invalid_signature' })
    expect(verifyAuthHook({ headers: {}, rawBody: Buffer.from(body), secrets: [SECRET] })).toMatchObject({ ok: false, reason: 'missing_headers' })
    expect(verifyAuthHook({ headers, rawBody: Buffer.alloc(0), secrets: [SECRET] })).toMatchObject({ ok: false, reason: 'empty_body' })
  })
})

describe('Auth hook statistics', () => {
  it('stores only a hashed receipt and the blocked flag', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'recorded', error: null })
    expect(await recordAuthHookOutcome({ blocked: true, webhookId: 'msg_1' }, { client: { rpc } })).toBe(true)
    expect(rpc).toHaveBeenCalledWith('security_center_record_auth_hook', { p_blocked: true, p_receipt: authHookReceipt('msg_1') })
    expect(authHookReceipt('msg_1')).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('msg_1')
  })

  it('treats a repeated webhook id as already handled', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'duplicate', error: null })
    expect(await recordAuthHookOutcome({ blocked: true, webhookId: 'msg_1' }, { client: { rpc } })).toBe(true)
  })

  it('writes only when the database is the project the hook was configured for', () => {
    const ref = 'armtslzspuebmlysnooq'
    expect(authHookTelemetryEnabled({ AUTH_HOOK_TELEMETRY_PROJECT_REF: ref, SUPABASE_URL: `https://${ref}.supabase.co` })).toBe(true)
    expect(authHookTelemetryEnabled({ AUTH_HOOK_TELEMETRY_PROJECT_REF: ref, SUPABASE_URL: 'https://bxmdlckrlwzdtcxnsqqr.supabase.co' })).toBe(false)
    expect(authHookTelemetryEnabled({ SUPABASE_URL: `https://${ref}.supabase.co` })).toBe(false)
  })

  it('never throws when the store fails', async () => {
    const rpc = vi.fn().mockRejectedValue(new Error('down'))
    expect(await recordAuthHookOutcome({ blocked: false, webhookId: 'msg_2' }, { client: { rpc } })).toBe(false)
  })
})
