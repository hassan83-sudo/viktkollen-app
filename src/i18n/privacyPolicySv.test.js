import { describe, expect, it } from 'vitest'
import { translationResources } from './resources.js'

describe('Swedish privacy policy matches the English one', () => {
  const sv = translationResources.sv.settings.legal
  const en = translationResources.en.settings.legal
  it('names the same providers, places and periods', () => {
    for (const term of ['Supabase (EU)', 'Vercel (USA)', 'SumUp', 'Resend', 'sjunde året', 'tio år']) expect(sv.dataText).toContain(term)
    for (const term of ['Supabase (EU)', 'Vercel (USA)', 'SumUp', 'Resend']) expect(en.dataText).toContain(term)
    for (const term of ['Google', 'OpenAI', 'Vercel AI Gateway', 'GBIF', 'iNaturalist', 'Wikimedia Commons', 'CC0, CC BY eller CC BY-SA', '30 dagar']) expect(sv.aiText).toContain(term)
    expect(sv.choicesText).toContain('support@appsonthego.se')
    expect(sv.choicesText).toContain('19 december 2026')
  })
})
