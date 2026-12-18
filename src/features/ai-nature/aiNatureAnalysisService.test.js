import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestNatureIdentification } from './aiNatureAnalysisService.js'

afterEach(() => vi.unstubAllGlobals())

describe('nature scan customer errors', () => {
  it.each([
    'Du har använt alla skanningar för den här perioden. Mat och AI Natur delar samma kvot.',
    'För många AI-anrop just nu. Försök igen senare.',
  ])('shows the server explanation: %s', async safeMessage => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 429, json: async () => ({ ok: false, error: { code: 'RATE_LIMITED', safeMessage } }) })))
    await expect(requestNatureIdentification({ image: new Blob(['fixture'], { type: 'image/jpeg' }), accessToken: 'fixture-token', consentToken: 'fixture-consent' })).rejects.toThrow(safeMessage)
  })

  it('keeps a safe fallback for an unavailable or malformed server response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => null })))
    await expect(requestNatureIdentification({ image: new Blob(['fixture'], { type: 'image/jpeg' }), accessToken: 'fixture-token', consentToken: 'fixture-consent' })).rejects.toThrow('AI Natur är inte tillgänglig just nu.')
  })
})
