import { evaluateSignupEmail } from './disposableEmail.js'

export const AUTH_HOOK_CUSTOMER_MESSAGE = 'Use a lasting email address. Temporary inboxes are not accepted. Contact Customer Service if this is a mistake.'

function readBody(request) {
  const body = request.body
  if (!body) return {}
  if (typeof body === 'object') return body
  try {
    return JSON.parse(body)
  } catch {
    return {}
  }
}

export function emailFromAuthHookPayload(payload) {
  return payload?.user?.email || payload?.email || payload?.record?.email || ''
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store')
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    return response.status(405).json({ error: { message: 'Method not allowed' } })
  }
  const secret = String(process.env.AUTH_HOOK_SECRET || '').trim()
  if (!secret) {
    return response.status(503).json({ error: { message: 'Hook is not configured' } })
  }
  const authorization = String(request.headers.authorization || request.headers.Authorization || '')
  if (authorization !== `Bearer ${secret}`) {
    return response.status(401).json({ error: { message: 'Unauthorized' } })
  }

  const verdict = evaluateSignupEmail(emailFromAuthHookPayload(readBody(request)))
  if (!verdict.allowed) {
    return response.status(400).json({
      error: {
        http_code: 400,
        message: AUTH_HOOK_CUSTOMER_MESSAGE,
      },
    })
  }
  return response.status(200).json({})
}
