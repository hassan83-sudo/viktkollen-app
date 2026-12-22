// Modelljämförelse för naturskanningen. Endast Preview och endast billing-admin.
// Kör exakt samma prompt, svarsschema, bildstorlek och token-tak som
// produktionsvägen, men låter administratören välja modell och bild-URL från
// en kort lista öppet licensierade källor. Inga bilder eller modelltexter loggas.
import { COMBINATION_STRATEGIES, runCombination, runLunaPreview } from './natureModelCombination.js'
import { requireBillingAdmin } from './billing/admin.js'
import { setNoStoreHeaders } from './aiRouteErrors.js'
import { NATURE_SCAN_PROMPT, decisionFromModel, publicNatureScanResult } from './natureScanDecision.js'
import { LUNA_RESPONSE_FORMAT, MAX_OUTPUT_TOKENS, natureScanStreamIdentity } from './natureScanHttpHandler.js'

const OPENAI_URL = 'https://api.openai.com/v1/responses'
const GATEWAY_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions'
const TIMEOUT_MS = 45000
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const IMAGE_HOSTS = new Set([
  'inaturalist-open-data.s3.amazonaws.com',
  'static.inaturalist.org',
  'flagcdn.com',
  'upload.wikimedia.org',
])

export const BENCHMARK_MODELS = Object.freeze({
  'gpt-6-luna': { provider: 'openai', model: 'gpt-6-luna', reasoning: 'none' },
  // Same as Production, but with high image detail instead of low.
  'gpt-6-luna-high': { provider: 'openai', model: 'gpt-6-luna', reasoning: 'none', detail: 'high' },
  'gpt-4.1-mini': { provider: 'openai', model: 'gpt-4.1-mini' },
  'gpt-5.6-luna': { provider: 'openai', model: 'gpt-5.6-luna', reasoning: 'none' },
  'gemini-3.5-flash-lite': { provider: 'gateway', model: 'google/gemini-3.5-flash-lite', reasoning: 'minimal', detail: 'low' },
  'gemini-3.1-flash-lite': { provider: 'gateway', model: 'google/gemini-3.1-flash-lite', reasoning: 'minimal', detail: 'low' },
  'gemini-3.6-flash': { provider: 'gateway', model: 'google/gemini-3.6-flash', reasoning: 'minimal', detail: 'low' },
  // Same prompt, schema and token cap; lowest available thinking, high image detail.
  'grok-4.20': { provider: 'gateway', model: 'spacexai/grok-4.20-non-reasoning', detail: 'high' },
  'grok-4.3': { provider: 'gateway', model: 'spacexai/grok-4.3', reasoning: 'low', detail: 'high' },
  'claude-haiku-5.5': { provider: 'gateway', model: 'anthropic/claude-haiku-5.5', detail: 'high' },
})

// Namnet går att visa så fort status, namn och vetenskapligt namn finns i
// strömmen, oavsett i vilken ordning modellen skriver fälten.
export function nameAvailable(text) {
  const status = /"status"\s*:\s*"(identified|flag|blocked|uncertain)"/.exec(text)?.[1]
  if (status === 'flag') return /"iso"\s*:\s*"[A-Za-z]{2}"/.test(text)
  if (status !== 'identified') return false
  return /"name"\s*:\s*"(?:[^"\\]|\\.)+"/.test(text) && /"latin"\s*:\s*"(?:[^"\\]|\\.)*"/.test(text)
}

async function* sseEvents(response) {
  const reader = response.body.getReader()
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
      try { yield JSON.parse(data) } catch { /* ignorera trasiga rader */ }
    }
  }
}

function openAiBody(config, imageUrl) {
  return {
    input: [{ role: 'user', content: [
      { type: 'input_text', text: NATURE_SCAN_PROMPT },
      { type: 'input_image', detail: config.detail || 'low', image_url: imageUrl },
    ] }],
    max_output_tokens: MAX_OUTPUT_TOKENS,
    model: config.model,
    store: false,
    stream: true,
    ...(config.reasoning ? { reasoning: { effort: config.reasoning } } : { temperature: 0.2 }),
    text: { format: LUNA_RESPONSE_FORMAT },
  }
}

// Gemini rejects enum lists that contain an empty string. For Gemini only, such
// enums become plain strings with the allowed values in the description; the
// app's own parser still validates every value afterwards.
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

function gatewayBody(config, imageUrl, simple = false) {
  return {
    model: config.model,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: MAX_OUTPUT_TOKENS,
    temperature: 0.2,
    messages: [{ role: 'user', content: [
      { type: 'text', text: NATURE_SCAN_PROMPT },
      { type: 'image_url', image_url: simple ? { url: imageUrl } : { url: imageUrl, detail: config.detail || 'low' } },
    ] }],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: LUNA_RESPONSE_FORMAT.name,
        strict: true,
        // Gemini always, others only on the retry: some providers reject empty-string enums.
        schema: config.model.startsWith('google/') || simple ? geminiCompatibleSchema(LUNA_RESPONSE_FORMAT.schema) : LUNA_RESPONSE_FORMAT.schema,
      },
    },
    // Lägsta tänkande ger kortast väntan; samma val som reasoning "none" för Luna.
    ...(simple || !config.reasoning ? {} : { reasoning_effort: config.reasoning }),
  }
}

export async function runBenchmarkModel({ key, image, env = process.env, oidcToken = '', fetchImpl = fetch }) {
  const config = BENCHMARK_MODELS[key]
  const dataUrl = `data:${image.contentType};base64,${image.data.toString('base64')}`
  const isOpenAi = config.provider === 'openai'
  const token = isOpenAi ? env.OPENAI_API_KEY : (env.AI_GATEWAY_API_KEY || oidcToken || env.VERCEL_OIDC_TOKEN)
  if (!token) return { ok: false, error: isOpenAi ? 'openai_not_configured' : 'gateway_not_configured' }
  const timing = { headersMs: null, firstTextMs: null, appIdentityMs: null, nameAvailableMs: null, completeMs: null }
  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  let text = ''
  let usage = null
  let fallback = false
  let firstError = ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const send = (simple) => fetchImpl(isOpenAi ? OPENAI_URL : GATEWAY_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(isOpenAi ? openAiBody(config, dataUrl) : gatewayBody(config, dataUrl, simple)),
      signal: controller.signal,
    })
    let response = await send(false)
    // Gateway: om tänkandenivå eller bilddetalj inte stöds, försök en gång utan dem.
    if (!isOpenAi && response.status === 400) {
      firstError = (await response.text().catch(() => '')).slice(0, 200)
      response = await send(true)
      fallback = true
    }
    timing.headersMs = elapsed()
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      return { ok: false, error: `http_${response.status}`, detail: detail.slice(0, 300), firstError, timing }
    }
    for await (const event of sseEvents(response)) {
      let delta = ''
      if (isOpenAi) {
        if (event.type === 'response.output_text.delta') delta = event.delta || ''
        if (event.type === 'response.completed') usage = event.response?.usage || null
        if (event.type === 'response.failed' || event.type === 'error') {
          // Keep the provider's own reason so failures can be explained.
          const reason = event.response?.error || event.error || { message: event.message, code: event.code }
          return { ok: false, error: 'provider_failed', detail: String(JSON.stringify(reason) || '').slice(0, 300), timing }
        }
      } else {
        delta = event.choices?.[0]?.delta?.content || ''
        if (event.usage) usage = event.usage
      }
      if (!delta) continue
      text += delta
      if (timing.firstTextMs === null) timing.firstTextMs = elapsed()
      if (timing.appIdentityMs === null && natureScanStreamIdentity(text)) timing.appIdentityMs = elapsed()
      if (timing.nameAvailableMs === null && nameAvailable(text)) timing.nameAvailableMs = elapsed()
    }
    timing.completeMs = elapsed()
  } catch (error) {
    return { ok: false, error: error?.name === 'AbortError' ? 'timeout' : 'network', timing }
  } finally {
    clearTimeout(timer)
  }
  let raw = null
  try { raw = JSON.parse(text) } catch { /* bedöms som ogiltigt svar nedan */ }
  const inputTokens = usage?.input_tokens ?? usage?.prompt_tokens ?? null
  const outputTokens = usage?.output_tokens ?? usage?.completion_tokens ?? null
  return {
    ok: true,
    validJson: raw !== null,
    raw,
    result: publicNatureScanResult(decisionFromModel(text)).result,
    timing,
    fallback,
    firstError,
    usage: { inputTokens, outputTokens, reasoningTokens: usage?.output_tokens_details?.reasoning_tokens ?? usage?.completion_tokens_details?.reasoning_tokens ?? null },
  }
}

async function fetchImage(url, fetchImpl) {
  let parsed
  try { parsed = new URL(url) } catch { return null }
  if (parsed.protocol !== 'https:' || !IMAGE_HOSTS.has(parsed.hostname)) return null
  let response = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 800 * attempt))
    response = await fetchImpl(parsed, { redirect: 'error', headers: { 'User-Agent': 'InfoOnTheGo-benchmark/1.0 (support@appsonthego.se)' } })
    if (response.status !== 429 && response.status < 500) break
  }
  if (!response.ok) {
    console.info('[api/nature-model-benchmark] Image fetch failed ' + JSON.stringify({ host: parsed.hostname, status: response.status }))
    return null
  }
  const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim()
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) return null
  const data = Buffer.from(await response.arrayBuffer())
  if (!data.length || data.length > MAX_IMAGE_BYTES) return null
  return { contentType, data }
}

export default async function natureModelBenchmarkHandler(request, response, {
  env = process.env,
  fetchImpl = fetch,
  requireAdmin = requireBillingAdmin,
} = {}) {
  setNoStoreHeaders(response)
  const fail = (status, code) => response.status(status).json({ ok: false, error: { code } })
  if (env.VERCEL_ENV !== 'preview') return fail(404, 'NOT_FOUND')
  if (request.method !== 'POST') return fail(405, 'INVALID_REQUEST')
  const admin = await requireAdmin(request).catch(() => null)
  if (!admin?.ok) return fail(admin?.status || 403, 'FORBIDDEN')
  let body
  try { body = typeof request.body === 'string' ? JSON.parse(request.body) : (request.body || {}) } catch { return fail(400, 'INVALID_REQUEST') }
  const models = Array.isArray(body.models) ? body.models.filter((key) => Object.hasOwn(BENCHMARK_MODELS, key)) : []
  if (!models.length || models.length > 7) return fail(400, 'INVALID_MODELS')
  const image = await fetchImage(String(body.imageUrl || ''), fetchImpl).catch(() => null)
  if (!image) return fail(400, 'INVALID_IMAGE')
  const headers = request.headers || {}
  const oidcToken = String(headers['x-vercel-oidc-token'] || '')
  const results = {}
  // Individual runs: one model after another in the client's (shuffled) order.
  // Combination runs (parallel: true): all models at the same time, as the app would.
  const parallel = body.parallel === true
  const strategy = COMBINATION_STRATEGIES.includes(body.strategy) ? body.strategy : ''
  let combination = null
  if (strategy) {
    const runModel = (key) => runBenchmarkModel({ key, image, env, oidcToken, fetchImpl })
    if (strategy === 'luna-preview' && (models.length !== 2 || models[0] !== 'gpt-6-luna-high')) return fail(400, 'INVALID_MODELS')
    combination = strategy === 'luna-preview' ? await runLunaPreview(models, runModel) : await runCombination(strategy, models, runModel)
    Object.assign(results, combination.results)
  } else if (parallel) {
    const values = await Promise.all(models.map((key) => runBenchmarkModel({ key, image, env, oidcToken, fetchImpl })))
    models.forEach((key, index) => { results[key] = values[index] })
  } else {
    for (const key of models) results[key] = await runBenchmarkModel({ key, image, env, oidcToken, fetchImpl })
  }
  const run = String(body.run || '').replace(/[^a-z0-9+._-]/gi, '').slice(0, 80)
  // Bara tider, tokenantal och artnamn loggas; aldrig bilden eller hela svaret.
  for (const [key, value] of Object.entries(results)) {
    console.info('[api/nature-model-benchmark] Result ' + JSON.stringify({
      image: String(body.imageId || '').slice(0, 60), model: key, order: models.indexOf(key), run, parallel, strategy, ok: value.ok, error: value.error || '',
      detail: String(value.detail || '').slice(0, 160), firstError: String(value.firstError || '').slice(0, 160), fallback: value.fallback || false,
      t: value.timing || null, usage: value.usage || null, validJson: value.validJson,
      raw: value.raw ? { status: value.raw.status, reason: value.raw.reason, iso: value.raw.iso, category: value.raw.category, rank: value.raw.rank, name: String(value.raw.name || '').slice(0, 60), latin: String(value.raw.latin || '').slice(0, 60), tox: String(value.raw.facts?.toxicity || '').slice(0, 120), safety: String(value.raw.facts?.safety || '').slice(0, 120) } : null,
      res: value.result ? { state: value.result.state, kind: value.result.kind, name: String(value.result.name || '').slice(0, 60), latin: String(value.result.latin || '').slice(0, 60), tox: String(value.result.facts?.toxicity || '').slice(0, 120), safety: String(value.result.facts?.safety || '').slice(0, 120) } : null,
    }))
  }
  if (combination) {
    console.info('[api/nature-model-benchmark] Combo ' + JSON.stringify({
      image: String(body.imageId || '').slice(0, 60), run, strategy, models, used: combination.used, wallMs: combination.wallMs,
      final: { kind: combination.final.kind, key: String(combination.final.key || '').slice(0, 60), name: String(combination.final.name || '').slice(0, 60) },
      ...(combination.preliminary ? {
        preliminary: { kind: combination.preliminary.kind, key: String(combination.preliminary.key || '').slice(0, 60) },
        preliminaryMs: combination.preliminaryMs, lunaDoneMs: combination.lunaDoneMs,
        finalParallel: { kind: combination.finalParallel.kind, key: String(combination.finalParallel.key || '').slice(0, 60) },
      } : {}),
    }))
  }
  return response.status(200).json({ ok: true, imageBytes: image.data.length, results, combination: combination ? { used: combination.used, wallMs: combination.wallMs, final: combination.final } : null })
}
