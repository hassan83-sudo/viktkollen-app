import { describe, expect, it } from 'vitest'
import { savedNatureConsentIsValid } from './natureScanProvider.js'

describe('saved nature scan consent after a provider change', () => {
  it('counts only for the provider it was given for', () => {
    expect(savedNatureConsentIsValid('google', 'gemini-3.5-flash-lite')).toBe(true)
    expect(savedNatureConsentIsValid('openai', 'gemini-3.5-flash-lite')).toBe(false)
    expect(savedNatureConsentIsValid('openai', 'gpt-6-luna-high')).toBe(true)
    expect(savedNatureConsentIsValid('google', 'gpt-6-luna-high')).toBe(false)
  })
  it('asks again for consents saved before providers were recorded', () => {
    expect(savedNatureConsentIsValid('1', 'gemini-3.5-flash-lite')).toBe(false)
    expect(savedNatureConsentIsValid('1', 'gpt-6-luna-high')).toBe(false)
    expect(savedNatureConsentIsValid(null)).toBe(false)
  })
})
