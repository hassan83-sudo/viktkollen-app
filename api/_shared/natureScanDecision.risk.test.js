import { describe, expect, it } from 'vitest'
import { decisionFromModel, NATURE_SCAN_PROMPT, publicNatureScanResult, riskLevelOf } from './natureScanDecision.js'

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
})
