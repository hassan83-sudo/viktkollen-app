// Nutrition for a meal found by the nature scan. Uses the food scan's own
// component rules and food bank match (a database lookup, not an AI call), so
// one photo still means one model call and one scan from the quota.
import { expandCompactPayload } from '../nutrition-photo-analysis/index.js'
import { calculateTotalsFromComponents, normalizePhotoComponents } from '../../src/services/nutritionPhotoEstimates.js'

const NUTRIENTS = Object.freeze(['calories', 'proteinG', 'carbsG', 'fatG'])

function range(value, decimals) {
  const min = Number(value?.min)
  const max = Number(value?.max)
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= 0) return null
  const round = (number) => Number(number.toFixed(decimals))
  return [round(Math.max(0, Math.min(min, max))), round(Math.max(min, max))]
}

/** Replaces the model's meal items with estimated nutrition ranges for the app. */
export async function withMealNutrition(decision, { accessToken = '', expand = expandCompactPayload } = {}) {
  if (decision?.kind !== 'meal') return decision
  const { mealInput, ...rest } = decision
  const items = Array.isArray(mealInput?.items) ? mealInput.items : []
  if (!items.length) return { ...rest, nutrition: null, components: [], estimateConfidence: 'low' }
  try {
    const { payload } = await expand({ items, wholeG: mealInput.wholeG, conf: 'medium' }, { accessToken })
    const components = normalizePhotoComponents(payload?.components || [])
    const totals = calculateTotalsFromComponents(components)
    const nutrition = {}
    for (const key of NUTRIENTS) {
      const value = range(totals?.[key], key === 'calories' ? 0 : 1)
      if (value) nutrition[key] = value
    }
    return {
      ...rest,
      nutrition: nutrition.calories ? nutrition : null,
      components: components.slice(0, 8).map((component) => ({
        name: String(component.name || '').slice(0, 50),
        grams: Number.isFinite(component.portionEstimate?.gramsMin) && Number.isFinite(component.portionEstimate?.gramsMax)
          ? [Math.round(component.portionEstimate.gramsMin), Math.round(component.portionEstimate.gramsMax)]
          : null,
      })).filter((component) => component.name),
      estimateConfidence: payload?.confidence === 'high' ? 'medium' : 'low',
    }
  } catch {
    // The identification still stands; only the estimate is left out.
    return { ...rest, nutrition: null, components: [], estimateConfidence: 'low' }
  }
}
