import { describe, expect, it } from 'vitest'
import { AI_GATEWAY_CHAT_URL } from './natureScanGateway.js'
import {
  FOOD_SCAN_GEMINI_MODEL,
  callGatewayFoodJson,
  foodScanGatewayBody,
  foodScanGatewayToken,
} from './foodScanGateway.js'

function sseResponse(events, status = 200) {
  const body = events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join('')
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body))
      controller.close()
    },
  }), { status, headers: { 'content-type': 'text/event-stream' } })
}

describe('food scan Gemini gateway', () => {
  it('uses the same Gemini 3.5 Flash-Lite model as nature scan', () => {
    expect(FOOD_SCAN_GEMINI_MODEL).toBe('google/gemini-3.5-flash-lite')
    const body = foodScanGatewayBody({
      imageUrl: 'data:image/jpeg;base64,AA',
      maxOutputTokens: 1400,
      prompt: 'p',
    })
    expect(body).toMatchObject({
      max_tokens: 1400,
      model: 'google/gemini-3.5-flash-lite',
      reasoning_effort: 'minimal',
      stream: true,
    })
    expect(body.messages[0].content[1].image_url.detail).toBe('high')
    expect(body.providerOptions).toEqual({ gateway: { disallowPromptTraining: true } })
  })

  it('reads the same Gateway token sources as nature scan', () => {
    expect(foodScanGatewayToken({ AI_GATEWAY_API_KEY: 'k' }, {})).toBe('k')
    expect(foodScanGatewayToken({}, { 'x-vercel-oidc-token': 'oidc' })).toBe('oidc')
    expect(foodScanGatewayToken({ VERCEL_OIDC_TOKEN: 'env-oidc' }, {})).toBe('env-oidc')
    expect(foodScanGatewayToken({}, {})).toBe('')
  })

  it('streams JSON from AI Gateway and keeps the request id header', async () => {
    let requestUrl = ''
    let requestHeaders = {}
    const fetchImpl = async (url, init) => {
      requestUrl = url
      requestHeaders = init.headers
      return sseResponse([{ choices: [{ delta: { content: '{"containsPerson":false}' } }] }, '[DONE]'])
    }
    const result = await callGatewayFoodJson({
      fetchImpl,
      imageUrl: 'x',
      maxOutputTokens: 10,
      prompt: 'p',
      requestId: 'op-food-1',
      timeoutMs: 1000,
      token: 't',
    })
    expect(requestUrl).toBe(AI_GATEWAY_CHAT_URL)
    expect(requestHeaders['X-Viktkollen-Request-Id']).toBe('op-food-1')
    expect(result).toEqual({ ok: true, value: { containsPerson: false } })
  })

  it('fails safely without a token and on broken JSON', async () => {
    expect((await callGatewayFoodJson({ token: '' })).error.code).toBe('serverConfiguration')
    const broken = await callGatewayFoodJson({
      fetchImpl: async () => sseResponse([{ choices: [{ delta: { content: '{"items"' } }] }]),
      imageUrl: 'x',
      prompt: 'p',
      timeoutMs: 1000,
      token: 't',
    })
    expect(broken.error.code).toBe('invalidProviderResponse')
  })
})
