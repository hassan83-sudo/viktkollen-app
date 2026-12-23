import { describe, expect, it } from 'vitest'
import { NATURE_SCAN_PROMPT, decisionFromModel, flagDecision, withoutSafetyClaims } from '../_shared/natureScanDecision.js'
import { natureScanStreamIdentity, needsFlagDetailRetry } from '../_shared/natureScanHttpHandler.js'

describe('nature scan decisions', () => {
  it('names a species and keeps people and fungi blocked; food is no longer blocked', () => {
    expect(decisionFromModel('{"status":"identified","category":"animal","rank":"species","name":"red fox","latin":"Vulpes vulpes","about":"A wild canid.","reason":"","iso":""}')).toMatchObject({
      state: 'identified',
      kind: 'species',
      name: 'red fox',
      latin: 'Vulpes vulpes',
      detail: 'A wild canid.',
    })
    expect(decisionFromModel('{"status":"blocked","name":"cat","reason":"human"}')).toEqual({
      state: 'blocked',
      name: '',
      latin: '',
      detail: 'People are not identified.',
    })
    expect(decisionFromModel('{"status":"blocked","reason":"fungus"}').detail).toBe('Fungi are not included.')
    // Prepared food is identified as a meal now; an old food block is never shown.
    expect(decisionFromModel('{"status":"blocked","reason":"food"}')).toMatchObject({ state: 'uncertain' })
    expect(NATURE_SCAN_PROMPT).not.toMatch(/processed food/i)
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

  it('returns the exact species with both names and the facts for its category', () => {
    const decision = decisionFromModel(JSON.stringify({
      status: 'identified',
      category: 'animal',
      rank: 'species',
      name: 'Atlantic salmon',
      latin: 'Salmo salar',
      about: 'A large migratory fish.',
      facts: {
        habitat: 'Rivers and the North Atlantic.',
        diet: 'Insects, crustaceans and fish.',
        floweringSeason: 'Not for animals.',
        safety: 'Not venomous.',
        interestingFacts: 'Returns to the river where it hatched.',
      },
    }))
    expect(decision).toMatchObject({ kind: 'species', category: 'animal', name: 'Atlantic salmon', latin: 'Salmo salar' })
    expect(decision.facts).toEqual({
      habitat: 'Rivers and the North Atlantic.',
      diet: 'Insects, crustaceans and fish.',
      interestingFacts: 'Returns to the river where it hatched.',
    })
    expect(decision.facts.floweringSeason).toBeUndefined()
  })

  it('keeps a general name as a group without species facts and never claims safety', () => {
    const group = decisionFromModel(JSON.stringify({
      status: 'identified',
      category: 'animal',
      rank: 'group',
      name: 'Salmon',
      latin: 'Salmonidae',
      about: 'A family of fish.',
      facts: { habitat: 'Rivers.', safety: 'Some fish carry parasites when raw.' },
    }))
    expect(group).toMatchObject({ kind: 'group', name: 'Salmon', latin: 'Salmonidae' })
    expect(group.facts).toEqual({ safety: 'Some fish carry parasites when raw.' })

    const notBinomial = decisionFromModel('{"status":"identified","category":"plant","rank":"species","name":"Oak","latin":"Quercus","facts":{"habitat":"Forests."}}')
    expect(notBinomial.kind).toBe('group')
    expect(notBinomial.facts).toEqual({})

    const produce = decisionFromModel(JSON.stringify({
      status: 'identified',
      category: 'produce',
      rank: 'species',
      name: 'Peanut',
      latin: 'Arachis hypogaea',
      facts: { safety: 'Peanuts are a common cause of severe allergy.', appearance: 'Pale shell with two seeds.' },
    }))
    expect(produce.facts.safety).toContain('allergy')
    const claim = decisionFromModel('{"status":"identified","category":"produce","rank":"species","name":"Pineapple","latin":"Ananas comosus","facts":{"safety":"Pineapple is safe to eat."}}')
    expect(claim.facts.safety).toBeUndefined()
    expect(decisionFromModel('{"status":"identified","name":"Thing","rank":"species","latin":"Abc def"}').state).toBe('uncertain')
  })

  it('adds continent, currency and facts to a flag result', () => {
    const sweden = decisionFromModel('{"status":"flag","iso":"SE","flagFacts":"The flag shows a yellow Nordic cross."}')
    expect(sweden).toMatchObject({ kind: 'flag', name: 'Sweden', continent: 'Europe', currency: 'Swedish Krona (SEK)', facts: 'The flag shows a yellow Nordic cross.' })
    expect(decisionFromModel('{"status":"flag","iso":"XX"}').state).toBe('uncertain')
  })

  it('supports flat national flags and retries only confidently recognized but unidentified flags', () => {
    expect(NATURE_SCAN_PROMPT).toContain('clean flat digital flag graphics')
    expect(NATURE_SCAN_PROMPT).toContain('category flag')
    expect(needsFlagDetailRetry({ status: 'uncertain', category: 'flag' })).toBe(true)
    expect(needsFlagDetailRetry({ status: 'uncertain', category: 'animal' })).toBe(false)
    expect(needsFlagDetailRetry({ status: 'flag', iso: 'JP', category: 'flag' })).toBe(false)
    expect(needsFlagDetailRetry({ status: 'blocked', reason: 'human', category: 'flag' })).toBe(false)
    expect(decisionFromModel('{"status":"uncertain","category":"flag","iso":""}').state).toBe('uncertain')
  })

  it('streams a validated country name immediately after a complete ISO code', () => {
    expect(natureScanStreamIdentity('{"status":"flag","reason":"","iso":"JP",')).toMatchObject({
      kind: 'flag', state: 'identified', name: 'Japan',
    })
    expect(natureScanStreamIdentity('{"status":"flag","reason":"","iso":"XX",')).toBeNull()
    expect(natureScanStreamIdentity('{"status":"flag","reason":"","iso":"J')).toBeNull()
    expect(natureScanStreamIdentity('{"status":"uncertain","reason":"","iso":"JP",')).toBeNull()
    expect(natureScanStreamIdentity('{"status":"blocked","reason":"human","iso":"JP",')).toBeNull()
    expect(natureScanStreamIdentity('{"status":"identified","reason":"","iso":"","category":"animal","rank":"species","name":"European robin","latin":"Erithacus rubecula",')).toMatchObject({
      kind: 'species', name: 'European robin',
    })
  })

  it('removes safety claims and keeps concrete warnings', () => {
    for (const claim of [
      'Not known to be dangerous or venomous.',
      'Not known to be venomous.',
      'Not known to be toxic.',
      'Generally harmless to humans.',
      'Safe to eat when ripe.',
      'Safe to touch.',
      'Pineapple is safe to eat.',
      'Poses no threat to humans.',
      'No known toxicity.',
    ]) expect(withoutSafetyClaims(claim)).toBe('')
    expect(withoutSafetyClaims('Not venomous, but can bite if handled.')).toBe('Can bite if handled.')
    expect(withoutSafetyClaims('Non-toxic to humans. The seeds are poisonous to dogs.')).toBe('The seeds are poisonous to dogs.')
    expect(withoutSafetyClaims('Considered safe for pets, although the sap can irritate skin.')).toBe('The sap can irritate skin.')
    expect(withoutSafetyClaims('Can cause severe allergic reactions in sensitive individuals.')).toBe('Can cause severe allergic reactions in sensitive individuals.')
    expect(withoutSafetyClaims('The berries are highly toxic; never eat them.')).toBe('The berries are highly toxic; never eat them.')

    const robin = decisionFromModel('{"status":"identified","category":"animal","rank":"species","name":"European robin","latin":"Erithacus rubecula","facts":{"safety":"Not known to be dangerous or venomous.","habitat":"Gardens."}}')
    expect(robin.facts.safety).toBeUndefined()
    expect(robin.facts.habitat).toBe('Gardens.')
  })
})
