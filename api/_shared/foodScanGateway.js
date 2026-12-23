// Food scan through Vercel AI Gateway (Chat Completions, streamed).
// Uses the same Gemini 3.5 Flash-Lite model as nature scan. Nature scan files
// are not changed. Only codes are logged by the caller; never the image or model text.

import { AI_GATEWAY_CHAT_URL } from './natureScanGateway.js'

export const FOOD_SCAN_GEMINI_MODEL = 'google/gemini-3.5-flash-lite'
export const FOOD_SCAN_GEMINI_CONFIG = Object.freeze({
  detail: 'high',
  model: FOOD_SCAN_GEMINI_MODEL,
  reasoning: 'minimal',
})

export function foodScanGatewayToken(env = process.env, headers = {}) {
  return env.AI_GATEWAY_API_KEY
    || headers['x-vercel-oidc-token']
    || headers['X-Vercel-Oidc-Token']
    || env.VERCEL_OIDC_TOKEN
    || ''
}

export function foodScanGatewayBody({ prompt, imageUrl, maxOutputTokens }) {
  return {
    model: FOOD_SCAN_GEMINI_MODEL,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: maxOutputTokens,
    temperature: 0.2,
    messages: [{ role: 'user', content: [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: imageUrl, detail: FOOD_SCAN_GEMINI_CONFIG.detail } },
    ] }],
    response_format: { type: 'json_object' },
    reasoning_effort: FOOD_SCAN_GEMINI_CONFIG.reasoning,
    providerOptions: { gateway: { disallowPromptTraining: true } },
  }
}

async function* sseEvents(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const chunks = buffer.split(/\n\n/)
    buffer = chunks.pop() || ''
    for (const chunk of chunks) {
      const data = chunk.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n')
      if (!data || data === '[DONE]') continue
      try { yield JSON.parse(data) } catch { /* skip a broken line */ }
    }
  }
}

function failure(code, extra = {}) {
  return { ok: false, error: { code, ...extra } }
}

export async function callGatewayFoodJson({
  fetchImpl = fetch,
  imageUrl,
  maxOutputTokens,
  onTextDelta,
  prompt,
  requestId = '',
  timeoutMs,
  token,
} = {}) {
  if (!token) return failure('serverConfiguration')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let text = ''
  try {
    const response = await fetchImpl(AI_GATEWAY_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(requestId ? { 'X-Viktkollen-Request-Id': requestId } : {}),
      },
      body: JSON.stringify(foodScanGatewayBody({ prompt, imageUrl, maxOutputTokens })),
      signal: controller.signal,
    })
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}))
      const code = response.status === 429 ? 'rateLimited' : response.status === 401 || response.status === 403 ? 'serverConfiguration' : 'providerUnavailable'
      return failure(code, {
        upstreamErrorCode: String(errorBody?.error?.code || errorBody?.error?.type || '').slice(0, 80),
        upstreamStatus: response.status,
        upstreamStatusText: response.statusText,
      })
    }
    if (!response.body) return failure('invalidProviderResponse', { parseErrorCode: 'emptyProviderBody' })
    const contentType = String(response.headers?.get?.('content-type') || '')
    if (!contentType.includes('event-stream')) {
      const parsed = await response.json().catch(() => null)
      text = typeof parsed?.output_text === 'string'
        ? parsed.output_text
        : typeof parsed?.choices?.[0]?.message?.content === 'string'
          ? parsed.choices[0].message.content
          : ''
      if (onTextDelta && text) {
        try { await onTextDelta(text) } catch { /* progress is best-effort */ }
      }
    } else {
      for await (const event of sseEvents(response.body)) {
        if (event.error) return failure('providerUnavailable', { upstreamErrorCode: String(event.error.type || event.error.code || 'stream_error').slice(0, 60) })
        const delta = event.choices?.[0]?.delta?.content
          || (event.type === 'response.output_text.delta' ? event.delta : '')
          || ''
        if (!delta) continue
        text += delta
        if (onTextDelta) {
          try { await onTextDelta(text) } catch { /* progress is best-effort */ }
        }
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError') return failure('timeout', { timeout: true })
    return failure('providerUnavailable', {
      fetchErrorCauseCode: String(error?.cause?.code || '').slice(0, 80),
      fetchErrorCauseMessage: String(error?.cause?.message || '').slice(0, 180),
      fetchErrorCauseName: String(error?.cause?.name || '').slice(0, 80),
      fetchErrorMessage: String(error?.message || '').slice(0, 180),
      fetchErrorName: String(error?.name || '').slice(0, 80),
      networkError: true,
    })
  } finally {
    clearTimeout(timer)
  }
  let value
  try { value = JSON.parse(text) } catch (error) {
    return failure('invalidProviderResponse', {
      parseError: true,
      parseErrorCode: text ? 'malformedProviderJson' : 'emptyProviderBody',
      parseErrorName: error?.name,
      outputTextPresent: Boolean(text),
    })
  }
  return { ok: true, value }
}
