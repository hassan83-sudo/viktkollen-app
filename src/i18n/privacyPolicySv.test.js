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
    expect(sv.choicesText).toContain('30 december 2026')
  })

  it('describes customer support data, screenshots and the 24-month deletion in every language with its own policy', () => {
    for (const code of ['sv', 'en', 'ar', 'es']) {
      const legal = translationResources[code].settings.legal
      expect(legal.support, code).toBeTruthy()
      for (const term of ['Report a problem', 'Supabase', 'Resend', '24']) expect(legal.supportText, code).toContain(term)
    }
    expect(sv.supportText).toContain('24 månader')
    expect(en.supportText).toContain('24 months')
    expect(en.supportText).toContain('not used for AI analysis')
    expect(en.dataText).toContain('does not save the photos you analyse with Nature scan')
    expect(en.choicesText).toContain('30 December 2026')
    // Languages without their own policy show the English text.
    expect(translationResources.de.settings.legal.supportText).toBe(en.supportText)
  })
})
