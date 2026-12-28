import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./MoreSection.jsx', import.meta.url), 'utf8')

describe('Subscriptions article keys', () => {
  it('gives the plan view and the withdrawal form different keys, so React never keeps a second payment section', () => {
    const start = source.indexOf('id="abonnemang"')
    const article = source.slice(start, source.indexOf('</article>', start))
    expect(article).toContain('<PlanComparison key={`plans-${userId}`}')
    expect(article).toContain('<ContractWithdrawal key={`withdrawal-${userId}`}')
    const keys = [...article.matchAll(/key=\{([^}]+\}?)\}/g)].map((match) => match[1])
    expect(new Set(keys).size).toBe(keys.length)
  })
})
