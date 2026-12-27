import { describe, expect, it } from 'vitest'
import { decisionFromModel, NATURE_SCAN_PROMPT, publicNatureScanResult, riskLevelOf } from './natureScanDecision.js'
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
})
