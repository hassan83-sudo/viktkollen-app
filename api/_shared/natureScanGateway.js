// Nature scan through Vercel AI Gateway (Chat Completions, streamed).
// Used for Gemini. The OpenAI (Luna) path in openaiGateway.js is unchanged.
// Only codes and timings are logged by the caller; never the image or model text.

export const AI_GATEWAY_CHAT_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions'

// Gemini rejects enum lists that contain an empty string. Such enums become
// plain strings with the allowed values in the description; the app's own
// parser (decisionFromModel) still validates every value afterwards.
export function geminiCompatibleSchema(node) {
  if (Array.isArray(node)) return node.map(geminiCompatibleSchema)
  if (!node || typeof node !== 'object') return node
  const copy = {}
  for (const [key, value] of Object.entries(node)) copy[key] = geminiCompatibleSchema(value)
  if (Array.isArray(copy.enum) && copy.enum.includes('')) {
    const allowed = copy.enum.filter((value) => value !== '')
    delete copy.enum
    copy.description = `${copy.description ? `${copy.description} ` : ''}One of: ${allowed.join(', ')}, or an empty string.`
  }
  return copy
}

export function natureGatewayBody({ model, reasoning, detail, prompt, imageUrl, responseFormat, maxOutputTokens }) {
  return {
    model,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: maxOutputTokens,
    temperature: 0.2,
    messages: [{ role: 'user', content: [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: imageUrl, detail } },
    ] }],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: responseFormat.name,
        strict: true,
        schema: model.startsWith('google/') ? geminiCompatibleSchema(responseFormat.schema) : responseFormat.schema,
      },
    },
    ...(reasoning ? { reasoning_effort: reasoning } : {}),
    // Route only to providers that do not train on the request (Google and Vertex both qualify).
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

/**
 * Streams one nature scan through AI Gateway.
 * onTextDelta receives the accumulated text, as with the OpenAI path.
 * Resolves to { ok: true, value, usage } or { ok: false, error: { code, upstreamStatus } }.
 */
export async function callGatewayNatureJson({
  config,
  prompt,
  imageUrl,
  responseFormat,
  maxOutputTokens,
  onTextDelta,
  timeoutMs,
  token,
  fetchImpl = fetch,
}) {
  if (!token) return failure('serverConfiguration')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let text = ''
  let usage = null
  try {
    const response = await fetchImpl(AI_GATEWAY_CHAT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(natureGatewayBody({ ...config, prompt, imageUrl, responseFormat, maxOutputTokens })),
      signal: controller.signal,
    })
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {})
      const code = response.status === 429 ? 'rateLimited' : response.status === 401 || response.status === 403 ? 'serverConfiguration' : 'providerUnavailable'
      return failure(code, { upstreamStatus: response.status })
    }
    if (!response.body) return failure('invalidProviderResponse', { parseErrorCode: 'emptyProviderBody' })
    for await (const event of sseEvents(response.body)) {
      if (event.error) return failure('providerUnavailable', { upstreamErrorCode: String(event.error.type || event.error.code || 'stream_error').slice(0, 60) })
      if (event.usage) usage = event.usage
      const delta = event.choices?.[0]?.delta?.content || ''
      if (!delta) continue
      text += delta
      if (onTextDelta) {
        try { await onTextDelta(text) } catch { /* progress is best-effort */ }
      }
    }
  } catch (error) {
    return failure(error?.name === 'AbortError' ? 'timeout' : 'providerUnavailable')
  } finally {
    clearTimeout(timer)
  }
  let value = null
  try { value = JSON.parse(text) } catch {
    return failure('invalidProviderResponse', { parseErrorCode: text ? 'malformedProviderJson' : 'emptyProviderBody' })
  }
  return {
    ok: true,
    value,
    usage: usage ? { inputTokens: usage.prompt_tokens ?? null, outputTokens: usage.completion_tokens ?? null } : null,
  }
}
