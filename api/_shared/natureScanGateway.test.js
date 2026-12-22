import { describe, expect, it } from 'vitest'
import { callGatewayNatureJson, geminiCompatibleSchema, natureGatewayBody } from './natureScanGateway.js'
import { NATURE_SCAN_MODELS, resolveNatureScanModel } from './natureScanHttpHandler.js'
import { NATURE_SCAN_ACTIVE_MODEL, NATURE_SCAN_MODEL_IDS, natureScanProvider } from '../../src/services/natureScanProvider.js'

const format = { name: 'nature_scan_result', schema: { type: 'object', properties: { reason: { type: 'string', enum: ['', 'fungus'] } } } }
const config = NATURE_SCAN_MODELS['gemini-3.5-flash-lite']

function sseResponse(events, status = 200) {
  const body = events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join('')
  return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(body)); controller.close() } }), { status })
}

describe('nature scan model selection', () => {
  it('uses Gemini 3.5 Flash-Lite and keeps Luna High for a quick switch back', () => {
    expect(NATURE_SCAN_ACTIVE_MODEL).toBe('gemini-3.5-flash-lite')
    expect(resolveNatureScanModel().model).toBe('google/gemini-3.5-flash-lite')
    expect(resolveNatureScanModel('gpt-6-luna-high')).toMatchObject({ id: 'gpt-6-luna-high', provider: 'openai', model: 'gpt-6-luna', detail: 'high' })
    for (const id of NATURE_SCAN_MODEL_IDS) expect(NATURE_SCAN_MODELS[id]).toBeTruthy()
  })
  it('names the provider that is actually used in the consent text', () => {
    expect(natureScanProvider('gemini-3.5-flash-lite')).toEqual({ providerKey: 'google', consentLead: 'Your photo is sent to Google through Vercel AI Gateway for AI-powered identification.' })
    expect(natureScanProvider('gpt-6-luna-high')).toEqual({ providerKey: 'openai', consentLead: 'Your photo is sent to OpenAI for AI-powered identification.' })
  })
  it('records Gemini usage under the AI Gateway provider and model', () => {
    expect(config.usage).toEqual({ provider: 'vercel.ai_gateway', model: 'google/gemini-3.5-flash-lite' })
  })
})

describe('AI Gateway request for nature scan', () => {
  it('sends the measured settings, forbids prompt training and makes empty enums Gemini-compatible', () => {
    const body = natureGatewayBody({ ...config, prompt: 'p', imageUrl: 'data:image/jpeg;base64,AA', responseFormat: format, maxOutputTokens: 1100 })
    expect(body).toMatchObject({ model: 'google/gemini-3.5-flash-lite', stream: true, reasoning_effort: 'minimal', max_tokens: 1100 })
    expect(body.messages[0].content[1].image_url.detail).toBe('low')
    expect(body.providerOptions).toEqual({ gateway: { disallowPromptTraining: true } })
    expect(body.response_format.json_schema.schema.properties.reason.enum).toBeUndefined()
    expect(geminiCompatibleSchema(format.schema).properties.reason.description).toContain('fungus')
  })
  it('streams the accumulated text and returns parsed JSON and usage', async () => {
    const seen = []
    const fetchImpl = async () => sseResponse([
      { choices: [{ delta: { content: '{"status":' } }] },
      { choices: [{ delta: { content: '"uncertain"}' } }] },
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 3 } },
      '[DONE]',
    ])
    const result = await callGatewayNatureJson({ config, prompt: 'p', imageUrl: 'x', responseFormat: format, maxOutputTokens: 10, timeoutMs: 1000, token: 't', fetchImpl, onTextDelta: (text) => seen.push(text) })
    expect(result).toEqual({ ok: true, value: { status: 'uncertain' }, usage: { inputTokens: 10, outputTokens: 3 } })
    expect(seen).toEqual(['{"status":', '{"status":"uncertain"}'])
  })
  it('fails safely without a token, on HTTP errors and on broken JSON', async () => {
    expect((await callGatewayNatureJson({ config, token: '' })).error.code).toBe('serverConfiguration')
    const http = await callGatewayNatureJson({ config, prompt: 'p', imageUrl: 'x', responseFormat: format, timeoutMs: 1000, token: 't', fetchImpl: async () => new Response('no', { status: 429 }) })
    expect(http.error).toMatchObject({ code: 'rateLimited', upstreamStatus: 429 })
    const broken = await callGatewayNatureJson({ config, prompt: 'p', imageUrl: 'x', responseFormat: format, timeoutMs: 1000, token: 't', fetchImpl: async () => sseResponse([{ choices: [{ delta: { content: '{"status"' } }] }]) })
    expect(broken.error.code).toBe('invalidProviderResponse')
  })
})
