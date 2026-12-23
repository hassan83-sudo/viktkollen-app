import { describe, expect, it, vi } from 'vitest'
import { NATURE_SCAN_PROMPT, decisionFromModel, mealIsMostlyMushrooms, publicNatureScanResult } from '../_shared/natureScanDecision.js'
import { withMealNutrition } from '../_shared/natureMealEstimate.js'
import { readFileSync } from 'node:fs'

const meal = (overrides = {}) => JSON.stringify({
  status: 'identified', reason: '', iso: '', category: 'meal', rank: 'group', name: 'Chicken with rice', latin: '',
  about: 'Grilled chicken breast served with white rice and a cream sauce.',
  facts: { safety: 'Contains milk in the cream sauce. It is safe to eat for most people.' },
  flagFacts: '',
  meal: {
    items: [
      { name: 'Grilled chicken breast', bank: 'Kyckling bröstfilé grillad', cat: 'protein', cook: 'grilled', g: [120, 160], per100: [165, 31, 0, 3.6] },
      { name: 'White rice', bank: 'Ris vitt kokt', cat: 'carbohydrate', cook: 'boiled', g: [150, 200], per100: [130, 2.7, 28, 0.3] },
      { name: 'Cream sauce', bank: 'Gräddsås', cat: 'sauce', cook: '', g: [40, 60], per100: [180, 2, 6, 16] },
    ],
    wholeG: [320, 420],
  },
  ...overrides,
})

describe('food in the nature scan', () => {
  it('asks the same model call to identify food and drink with an estimate', () => {
    expect(NATURE_SCAN_PROMPT).toMatch(/category meal/)
    expect(NATURE_SCAN_PROMPT).toMatch(/per100/)
    expect(NATURE_SCAN_PROMPT).toMatch(/Never name a mushroom species/)
    expect(NATURE_SCAN_PROMPT).toMatch(/real person/)
    const handler = readFileSync(new URL('../_shared/natureScanHttpHandler.js', import.meta.url), 'utf8')
    expect(handler).toMatch(/"meal"\s*\]/)
    expect(handler).not.toMatch(/"food",/)
  })

  it('identifies a cooked dish as a meal with allergens and no safety claim', () => {
    const decision = decisionFromModel(meal())
    expect(decision).toMatchObject({ state: 'identified', kind: 'meal', category: 'meal', name: 'Chicken with rice' })
    expect(decision.facts.safety).toMatch(/milk/)
    expect(decision.facts.safety).not.toMatch(/safe to eat/i)
    expect(decision.mealInput.items).toHaveLength(3)
  })

  it('never identifies mushrooms: a mushroom dish is excluded, a minor part stays generic', () => {
    expect(decisionFromModel(meal({ name: 'Creamy mushroom soup' }))).toMatchObject({ state: 'excluded', detail: 'Fungi are not included.' })
    const dominated = JSON.parse(meal())
    dominated.name = 'Pan-fried dish'
    dominated.meal.items = [{ name: 'Chanterelles', bank: 'Kantareller stekta', cat: 'vegetables', cook: 'fried', g: [200, 250], per100: [40, 2, 3, 2] }, { name: 'Toast', bank: 'Rostat bröd', cat: 'carbohydrate', cook: 'baked', g: [40, 50], per100: [280, 9, 50, 4] }]
    expect(decisionFromModel(JSON.stringify(dominated)).state).toBe('excluded')
    const minor = JSON.parse(meal())
    minor.name = 'Pizza'
    minor.meal.items = [{ name: 'Pizza', bank: 'Pizzadeg tillagad', cat: 'carbohydrate', cook: 'baked', g: [250, 300], per100: [250, 10, 30, 9] }, { name: 'Porcini slices', bank: 'Karljohansvamp', cat: 'vegetables', cook: 'baked', g: [20, 30], per100: [30, 3, 3, 0.5] }]
    const decision = decisionFromModel(JSON.stringify(minor))
    expect(decision.kind).toBe('meal')
    expect(decision.mealInput.items.map((item) => item.name)).toEqual(['Pizza', 'Mushrooms'])
    expect(mealIsMostlyMushrooms('Fish and chips', [])).toBe(false)
  })

  it('still blocks people and keeps nature results unchanged', () => {
    expect(decisionFromModel('{"status":"blocked","reason":"human"}').detail).toBe('People are not identified.')
    expect(decisionFromModel('{"status":"identified","category":"animal","rank":"species","name":"red fox","latin":"Vulpes vulpes","about":"A wild canid."}').kind).toBe('species')
  })

  it('adds nutrition ranges from the food scan rules without another model call', async () => {
    const expand = vi.fn(async (payload) => ({
      payload: {
        confidence: 'medium',
        components: payload.items.map((item, index) => ({
          id: `c${index}`, name: item.name, bankName: item.bank, category: item.cat, cookingMethods: [], confidence: 'medium', identityConfidence: 'medium', alternatives: [],
          aiPer100: { calories: item.per100[0], protein: item.per100[1], carbs: item.per100[2], fat: item.per100[3] },
          portionEstimate: { gramsMin: item.g[0], gramsMax: item.g[1], confidence: 'medium' },
          nutritionEstimate: {
            calories: { min: item.per100[0] * item.g[0] / 100, max: item.per100[0] * item.g[1] / 100 },
            proteinG: { min: item.per100[1] * item.g[0] / 100, max: item.per100[1] * item.g[1] / 100 },
            carbsG: { min: item.per100[2] * item.g[0] / 100, max: item.per100[2] * item.g[1] / 100 },
            fatG: { min: item.per100[3] * item.g[0] / 100, max: item.per100[3] * item.g[1] / 100 },
          },
        })),
      },
    }))
    const decision = await withMealNutrition(decisionFromModel(meal()), { accessToken: 'session', expand })
    expect(expand).toHaveBeenCalledTimes(1)
    expect(expand.mock.calls[0][1]).toEqual({ accessToken: 'session' })
    expect(decision.mealInput).toBeUndefined()
    expect(decision.nutrition.calories[0]).toBeGreaterThan(300)
    expect(decision.nutrition.calories[1]).toBeGreaterThan(decision.nutrition.calories[0])
    expect(decision.nutrition.proteinG[0]).toBeGreaterThan(30)
    expect(decision.components.map((component) => component.name)).toEqual(expect.arrayContaining(['White rice', 'Cream sauce']))
    const published = publicNatureScanResult(decision).result
    expect(published).toMatchObject({ kind: 'meal', state: 'identified', name: 'Chicken with rice' })
    expect(published.mealInput).toBeUndefined()
  })

  it('keeps the identification when the estimate cannot be made', async () => {
    const decision = await withMealNutrition(decisionFromModel(meal()), { expand: async () => { throw new Error('offline') } })
    expect(decision).toMatchObject({ kind: 'meal', name: 'Chicken with rice', nutrition: null })
  })
})
