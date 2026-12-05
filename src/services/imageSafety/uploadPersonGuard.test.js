import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The on-device check is replaced so the test can decide its verdict; the
// upload paths of Matskanning and AI Natur are the real ones.
const verdict = { next: 'clear' }
vi.mock('./localPersonDetection.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    assertNoPersonInImage: vi.fn(async () => {
      if (verdict.next === 'person') throw new actual.PersonCheckError('person-detected', 'Bilden innehåller en människa. Välj en bild utan människor.')
      if (verdict.next === 'unavailable') throw new actual.PersonCheckError('check-unavailable', 'Bilden kunde inte kontrolleras för människor på den här enheten och skickades därför inte. Försök igen, eller använd en annan webbläsare.')
    }),
  }
})

const { analyzeNutritionPhoto } = await import('../nutritionPhotoAnalysisProvider.js')
const { requestNatureIdentification } = await import('../../features/ai-nature/aiNatureAnalysisService.js')

const MESSAGE = 'Bilden innehåller en människa. Välj en bild utan människor.'
const photo = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })

describe('Matskanning: no upload of photos with people', () => {
  let fetchMock
  beforeEach(() => {
    fetchMock = vi.fn(async () => { throw new Error('nothing may be sent') })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    verdict.next = 'clear'
    vi.unstubAllGlobals()
  })

  it('stops before consent and upload when a person is detected on the device', async () => {
    verdict.next = 'person'
    const result = await analyzeNutritionPhoto({ preprocessedImage: photo, mealType: 'Lunch' }, { providerType: 'remote', consentApproved: true })
    expect(result).toMatchObject({ ok: false, analysis: null, errorCode: 'PERSON_DETECTED', warning: MESSAGE })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stops before consent and upload when the check cannot run', async () => {
    verdict.next = 'unavailable'
    const result = await analyzeNutritionPhoto({ preprocessedImage: photo, mealType: 'Lunch' }, { providerType: 'remote', consentApproved: true })
    expect(result).toMatchObject({ ok: false, analysis: null, errorCode: 'PERSON_CHECK_UNAVAILABLE' })
    expect(result.warning).toContain('kunde inte kontrolleras')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('AI Natur: server rejection shows the same message', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the exact message for a JSON rejection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, error: { code: 'PERSON_DETECTED', safeMessage: MESSAGE } }), { status: 422, headers: { 'content-type': 'application/json' } })))
    await expect(requestNatureIdentification({ image: photo, accessToken: 't', consentToken: 'c' })).rejects.toThrow(new Error(MESSAGE))
  })

  it('shows the exact message for a streamed rejection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`data: ${JSON.stringify({ type: 'error', ok: false, code: 'PERSON_DETECTED' })}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } })))
    await expect(requestNatureIdentification({ image: photo, accessToken: 't', consentToken: 'c', onProgress: () => {} })).rejects.toThrow(new Error(MESSAGE))
  })
})
