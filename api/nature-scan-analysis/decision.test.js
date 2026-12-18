import { describe, expect, it } from 'vitest'
import { decisionFromModel, flagDecision } from '../_shared/natureScanDecision.js'

describe('nature scan decisions', () => {
  it('names a species and keeps people, fungi and processed food blocked', () => {
    expect(decisionFromModel('{"status":"identified","name":"red fox","latin":"Vulpes vulpes","description":"A wild canid.","reason":"","iso":""}')).toMatchObject({
      state: 'identified',
      name: 'red fox',
      latin: 'Vulpes vulpes',
    })
    expect(decisionFromModel('{"status":"blocked","name":"cat","reason":"human"}')).toEqual({
      state: 'blocked',
      name: '',
      latin: '',
      detail: 'People are not identified.',
    })
    expect(decisionFromModel('{"status":"blocked","reason":"fungus"}').detail).toBe('Fungi are not included.')
    expect(decisionFromModel('{"status":"blocked","reason":"food"}').detail).toBe('Processed foods are not identified.')
  })

  it('does not guess a species name and does not block flags', () => {
    expect(decisionFromModel('{"status":"uncertain","name":"fox","latin":"Vulpes vulpes","description":"maybe"}')).toEqual({
      state: 'uncertain',
      name: '',
      latin: '',
      detail: 'Cannot be identified with certainty.',
    })
    expect(decisionFromModel('{"status":"blocked","reason":"flag"}').state).toBe('uncertain')
    const sweden = flagDecision('SE')
    expect(sweden.kind).toBe('flag')
    expect(sweden.name).toBe('Sweden')
    expect(sweden.capital).toBeTruthy()
    expect(sweden.populationYear).toBeGreaterThan(2000)
    expect(sweden.cities.length).toBeGreaterThan(0)
    expect(sweden.cities[0].year).toBeGreaterThan(2000)
  })
})
