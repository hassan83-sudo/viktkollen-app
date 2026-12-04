import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestNatureIdentification } from './aiNatureAnalysisService.js'

const photo = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
const sse = (...events) => new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
  status: 200,
  headers: { 'content-type': 'text/event-stream', 'x-vercel-id': 'arn1::test-ref' },
})

describe('AI Natur: streamed errors after HTTP 200', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('explains a provider timeout instead of a generic upload message, with the reference', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse({ type: 'progress', name: 'Gädda' }, { type: 'error', ok: false, code: 'PROVIDER_TIMEOUT' })))
    const names = []
    await expect(requestNatureIdentification({ image: photo, accessToken: 't', consentToken: 'c', onProgress: (name) => names.push(name) }))
      .rejects.toThrow('Analysen tog för lång tid och avbröts. Försök igen. Referens arn1::test-ref.')
    expect(names).toEqual(['Gädda'])
  })

  it('names the error code for other streamed failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse({ type: 'error', ok: false, code: 'PROVIDER_UNAVAILABLE' })))
    await expect(requestNatureIdentification({ image: photo, accessToken: 't', consentToken: 'c', onProgress: () => {} }))
      .rejects.toThrow('Bildanalysen avbröts efter uppladdningen (PROVIDER_UNAVAILABLE). Referens arn1::test-ref.')
  })
})
