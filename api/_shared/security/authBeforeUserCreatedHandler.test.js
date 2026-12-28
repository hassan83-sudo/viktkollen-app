import { afterEach, describe, expect, it } from 'vitest'
import handler, { AUTH_HOOK_CUSTOMER_MESSAGE } from './authBeforeUserCreatedHandler.js'

function createResponse() {
  return {
    headers: {},
    payload: null,
    statusCode: 200,
    json(payload) {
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

async function invoke({ body, method = 'POST', secret = 'hook-secret' } = {}) {
  const previous = process.env.AUTH_HOOK_SECRET
  process.env.AUTH_HOOK_SECRET = secret
  const response = createResponse()
  await handler({
    body,
    headers: { authorization: `Bearer ${secret}` },
    method,
  }, response)
  process.env.AUTH_HOOK_SECRET = previous
  return response
}

describe('Auth before-user-created hook', () => {
  afterEach(() => {
    delete process.env.AUTH_HOOK_SECRET
  })

  it('rejects disposable inboxes with a customer-safe message and no email echo', async () => {
    const response = await invoke({ body: { user: { email: 'temp@mailinator.com' } } })
    expect(response.statusCode).toBe(400)
    expect(response.payload.error.message).toBe(AUTH_HOOK_CUSTOMER_MESSAGE)
    expect(JSON.stringify(response.payload)).not.toContain('mailinator')
    expect(JSON.stringify(response.payload)).not.toContain('temp@')
  })

  it('allows Outlook, Live and unknown domains without calling any mail API', async () => {
    expect((await invoke({ body: { user: { email: 'name@outlook.com' } } })).statusCode).toBe(200)
    expect((await invoke({ body: { user: { email: 'hassan83@live.se' } } })).statusCode).toBe(200)
    expect((await invoke({ body: { user: { email: 'owner@appsonthego.se' } } })).statusCode).toBe(200)
  })

  it('refuses unauthenticated hook calls', async () => {
    process.env.AUTH_HOOK_SECRET = 'hook-secret'
    const response = createResponse()
    await handler({
      body: { user: { email: 'temp@mailinator.com' } },
      headers: { authorization: 'Bearer other' },
      method: 'POST',
    }, response)
    expect(response.statusCode).toBe(401)
  })
})
