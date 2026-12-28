import { describe, expect, it } from 'vitest'
import { decisionFromModel, flagDecision, flagImageOf, NATURE_SCAN_PROMPT, publicNatureScanResult, riskLevelOf, withoutSafetyClaims } from './natureScanDecision.js'
import { LUNA_RESPONSE_FORMAT } from './natureScanHttpHandler.js'

describe('nature scan risk level', () => {
  it('asks for the level in the same answer and never as low when unsure', () => {
    expect(NATURE_SCAN_PROMPT).toContain('"riskLevel":"low|moderate|high|unknown"')
    expect(NATURE_SCAN_PROMPT).toContain('never choose low when unsure')
  })

  it('reads the level from the same model answer and drops it without a safety text', () => {
    const answer = (riskLevel, toxicity) => JSON.stringify({ status: 'identified', category: 'plant', rank: 'species', name: 'Foxglove', latin: 'Digitalis purpurea', about: 'Tall plant.', facts: { toxicity }, riskLevel })
    expect(decisionFromModel(answer('high', 'All parts are highly poisonous.')).riskLevel).toBe('high')
    expect(decisionFromModel(answer('low', '')).riskLevel).toBe('unknown')
    expect(decisionFromModel(answer('banana', 'Poisonous.')).riskLevel).toBe('unknown')
    expect(publicNatureScanResult(decisionFromModel(answer('moderate', 'Poisonous if eaten.'))).result.riskLevel).toBe('moderate')
    expect(riskLevelOf('low', { safety: 'Can sting.' })).toBe('low')
  })

  it('lets the model return the level: it is part of the strict answer schema', () => {
    const { properties, required } = LUNA_RESPONSE_FORMAT.schema
    expect(properties.riskLevel).toEqual({ type: 'string', enum: ['low', 'moderate', 'high', 'unknown'] })
    expect(required).toContain('riskLevel')
  })

  it('carries a low level for mild risks, such as blackberries, through to the public result', () => {
    const raw = JSON.stringify({ status: 'identified', reason: '', iso: '', category: 'produce', rank: 'species', name: 'Blackberry', latin: 'Rubus fruticosus', about: 'A bramble fruit.', facts: { safety: 'Unripe berries may cause mild stomach upset.' }, riskLevel: 'low', flagFacts: '' })
    expect(publicNatureScanResult(decisionFromModel(raw)).result.riskLevel).toBe('low')
  })

  it('asks for risks only, never preparation or handling advice', () => {
    expect(NATURE_SCAN_PROMPT).toContain('Describe only the risks')
    expect(NATURE_SCAN_PROMPT).toContain('never suggest that washing, cooking or any other preparation makes it safe')
    expect(NATURE_SCAN_PROMPT).toContain('Low never means that it is safe to eat or handle')
  })

  it('drops eating, washing and handling advice but keeps the warning next to it', () => {
    expect(withoutSafetyClaims('Unripe berries can cause mild stomach upset. Wild berries should be washed thoroughly before consumption to remove parasites.')).toBe('Unripe berries can cause mild stomach upset.')
    expect(withoutSafetyClaims('Raw beans contain lectins that can cause severe vomiting; they are safe once cooked.')).toBe('Raw beans contain lectins that can cause severe vomiting.')
    expect(withoutSafetyClaims('The sap can irritate skin, so wear gloves when handling it.')).toBe('The sap can irritate skin.')
    expect(withoutSafetyClaims('All parts are highly poisonous to people and pets; eating it can be fatal.')).toBe('All parts are highly poisonous to people and pets; eating it can be fatal.')
  })
})

describe('flag reference picture', () => {
  it('comes from Wikimedia Commons with a public-domain licence and needs no lookup', () => {
    expect(flagImageOf('es')).toEqual({
      url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Flag_of_Spain.svg?width=320',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Flag_of_Spain.svg',
      license: 'Public domain',
      licenseUrl: 'https://commons.wikimedia.org/wiki/File:Flag_of_Spain.svg',
    })
    expect(publicNatureScanResult(flagDecision('SE')).result.flagImage.sourceUrl).toBe('https://commons.wikimedia.org/wiki/File:Flag_of_Sweden.svg')
    expect(flagImageOf('XX')).toBeNull()
  })
})

describe('clearer risk classification', () => {
  it('keeps general, allergy, eating/touch, variety and identification risks apart', () => {
    for (const label of ['"Eating:"', '"Touch:"', '"Allergy:"', '"Varieties:"', '"Identification:"']) expect(NATURE_SCAN_PROMPT).toContain(label)
    expect(NATURE_SCAN_PROMPT).toContain('bitter almonds contain amygdalin')
    expect(NATURE_SCAN_PROMPT).toContain('An allergy risk on its own does not raise the level')
    expect(NATURE_SCAN_PROMPT).toContain('use the level of the more dangerous one and explain the uncertainty under Identification')
  })

  it('keeps all labelled parts and the higher level for almonds that may be bitter', () => {
    const safety = 'Eating: Bitter almonds contain amygdalin, which releases cyanide and can be fatal. Allergy: Almonds can cause severe reactions in people with a nut allergy. Varieties: Sweet almonds do not contain significant amygdalin. Identification: The photo cannot show whether these are sweet or bitter almonds.'
    const raw = JSON.stringify({ status: 'identified', category: 'produce', rank: 'species', name: 'Almond', latin: 'Prunus dulcis', about: 'A nut.', facts: { safety }, riskLevel: 'high' })
    const result = publicNatureScanResult(decisionFromModel(raw)).result
    expect(result.riskLevel).toBe('high')
    expect(result.facts.safety).toBe(safety)
  })
})
