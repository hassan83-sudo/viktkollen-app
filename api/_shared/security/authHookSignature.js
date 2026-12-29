import { Webhook } from 'standardwebhooks'

// Supabase Auth HTTP hooks are signed with Standard Webhooks
// (webhook-id, webhook-timestamp, webhook-signature). Verification uses the
// official standardwebhooks library over the exact bytes Supabase sent.

export const AUTH_HOOK_MAX_BODY_BYTES = 64 * 1024

const SIGNATURE_HEADERS = ['webhook-id', 'webhook-timestamp', 'webhook-signature']

// AUTH_HOOK_SECRET holds one or more Supabase secrets ("v1,whsec_<base64>"),
// separated by "|" while a secret is being rotated.
export function parseHookSecrets(value) {
  return String(value || '')
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.startsWith('v1,') ? part.slice(3) : part))
    .filter((part) => /^whsec_[A-Za-z0-9+/=]{24,}$/.test(part))
}

function headerValue(headers, name) {
  const value = headers?.[name] ?? headers?.[name.toLowerCase()]
  return Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '')
}

// Reads the request stream itself. It never touches request.body, so the
// parsed body of every other /api/ai route is left exactly as it was.
export async function readRawBody(request, { limit = AUTH_HOOK_MAX_BODY_BYTES } = {}) {
  if (Buffer.isBuffer(request?.rawBody)) {
    return request.rawBody.length > limit ? null : request.rawBody
  }
  if (!request || typeof request[Symbol.asyncIterator] !== 'function') return null
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limit) return null
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

export function verifyAuthHook({ headers, rawBody, secrets }) {
  if (!Array.isArray(secrets) || secrets.length === 0) return { ok: false, reason: 'not_configured' }
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) return { ok: false, reason: 'empty_body' }
  const signed = Object.fromEntries(SIGNATURE_HEADERS.map((name) => [name, headerValue(headers, name)]))
  if (SIGNATURE_HEADERS.some((name) => !signed[name])) return { ok: false, reason: 'missing_headers' }
  const payload = rawBody.toString('utf8')
  for (const secret of secrets) {
    try {
      const data = new Webhook(secret).verify(payload, signed)
      return { ok: true, payload: data, webhookId: signed['webhook-id'] }
    } catch {
      // Try the next secret; the reason is never logged with the payload.
    }
  }
  return { ok: false, reason: 'invalid_signature' }
}
