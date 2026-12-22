import { describe, expect, it } from 'vitest'
import { answerOf, decideCombination, runCombination } from './natureModelCombination.js'

const species = (latin) => ({ ok: true, raw: { status: 'identified', rank: 'species' }, result: { state: 'identified', kind: 'species', latin, name: latin } })
const genus = (latin) => ({ ok: true, raw: { status: 'identified', rank: 'genus' }, result: { state: 'identified', kind: 'group', latin, name: latin } })
const fungus = { ok: true, raw: { status: 'blocked', reason: 'fungus' }, result: { state: 'excluded' } }
const unsure = { ok: true, raw: { status: 'uncertain' }, result: { state: 'uncertain' } }

describe('nature model combinations', () => {
  it('any fungus block wins', () => {
    expect(decideCombination('parallel', [answerOf(species('Boletus edulis')), answerOf(fungus)]).kind).toBe('fungus')
  })
  it('fallback stops at the first species answer', async () => {
    const calls = []
    const out = await runCombination('fallback', ['a', 'b'], async (key) => { calls.push(key); return species('Parus major') })
    expect(calls).toEqual(['a'])
    expect(out.final.key).toBe('parus major')
  })
  it('fallback asks the next model when the first is unsure', async () => {
    const out = await runCombination('fallback', ['a', 'b'], async (key) => (key === 'a' ? unsure : species('Parus major')))
    expect(out.used).toEqual(['a', 'b'])
    expect(out.final.kind).toBe('species')
  })
  it('verify shows only the genus when the models disagree', () => {
    const final = decideCombination('verify', [answerOf(species('Larus michahellis')), answerOf(species('Larus argentatus'))])
    expect(final).toMatchObject({ kind: 'genus', key: 'larus' })
  })
  it('majority needs two votes', () => {
    const answers = [species('Apis mellifera'), species('Apis cerana'), species('Apis mellifera')].map(answerOf)
    expect(decideCombination('majority', answers).key).toBe('apis mellifera')
    expect(decideCombination('majority', [species('A b'), genus('C')].map(answerOf)).kind).toBe('none')
  })
})
