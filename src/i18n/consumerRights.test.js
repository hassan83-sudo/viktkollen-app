import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { consumerRightsByLanguage } from './consumerRightsResources.js'
import { supportedLanguageCodes } from './languages.js'
import { translationResources } from './resources.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('köpvillkor: konsumenträttigheter', () => {
  it('finns översatt på alla språk som appen stöder', () => {
    expect(Object.keys(consumerRightsByLanguage).sort()).toEqual([...supportedLanguageCodes].sort())
    for (const code of supportedLanguageCodes) {
      const legal = translationResources[code].settings.legal
      expect(legal.consumerRights, code).toBe(consumerRightsByLanguage[code].consumerRights)
      expect(legal.consumerRightsText, code).toBe(consumerRightsByLanguage[code].consumerRightsText)
      expect(legal.consumerRightsText.trim().length, code).toBeGreaterThan(30)
      if (code !== 'en') expect(legal.consumerRightsText, code).not.toBe(consumerRightsByLanguage.en.consumerRightsText)
    }
  })

  it('har den svenska texten ordagrant och behåller övriga köpvillkor', () => {
    const legal = translationResources.sv.settings.legal
    expect(legal.consumerRights).toBe('Konsumenträttigheter')
    expect(legal.consumerRightsText).toBe('Kunden behåller alltid sina lagstadgade konsumenträttigheter enligt tillämplig lagstiftning. Vid fel på tjänsten har kunden rätt till åtgärd eller återbetalning enligt gällande lag.')
    expect(legal.terms).toBe('Köpvillkor')
    expect(legal.paymentText).toMatch(/^Betald plan:/)
    expect(translationResources.es.settings.legal.usageText).toMatch(/^Eres responsable/)
  })

  it('visas under köpvillkoren, efter användningen och före kontakt', () => {
    // The purchase terms are shared by Settings and the sign-up form.
    const source = readFileSync(join(root, 'src/components/legal/LegalDocuments.jsx'), 'utf8')
    const terms = source.slice(source.indexOf("t('legal.usageText')"), source.indexOf('export function PrivacyPolicyText'))
    const order = ["t('legal.usageText')", "t('legal.consumerRights')", "t('legal.consumerRightsText')", "t('legal.contact')"].map((key) => terms.indexOf(key))
    expect(order.every((index) => index >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })
})
