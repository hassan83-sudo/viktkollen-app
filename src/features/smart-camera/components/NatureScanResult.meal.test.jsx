/* @vitest-environment jsdom */
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { NatureResult } from './NatureScanResult.jsx'

afterEach(() => cleanup())

const meal = {
  state: 'identified',
  kind: 'meal',
  category: 'meal',
  name: 'Chicken with rice',
  latin: '',
  detail: 'Grilled chicken with rice and cream sauce.',
  facts: { safety: 'Contains milk.' },
  nutrition: { calories: [430, 560], proteinG: [40, 52.5], carbsG: [44, 59], fatG: [12, 16] },
  components: [{ name: 'White rice', grams: [150, 200] }, { name: 'Cream sauce', grams: null }],
  estimateConfidence: 'low',
}

it('shows the dish, estimated nutrition, components and allergens', () => {
  render(<NatureResult decision={meal} elapsedMs={2100} />)
  expect(screen.getByRole('heading', { name: 'Chicken with rice' })).toBeTruthy()
  expect(screen.getByText('Estimated nutrition')).toBeTruthy()
  expect(screen.getByText('430–560 kcal')).toBeTruthy()
  expect(screen.getByText('40–53 g')).toBeTruthy()
  expect(screen.getByText('White rice (150–200 g), Cream sauce')).toBeTruthy()
  expect(screen.getByText('Contains milk.')).toBeTruthy()
  expect(screen.getByText(/Do not rely on them for allergies/)).toBeTruthy()
  expect(screen.queryByText(/Exact species uncertain/)).toBeNull()
})

it('says so when nutrition could not be estimated and still warns about allergens', () => {
  render(<NatureResult decision={{ ...meal, nutrition: null, components: [], facts: {} }} />)
  expect(screen.getByText('The nutrition could not be estimated from this photo.')).toBeTruthy()
  expect(screen.getByText(/Allergens cannot be confirmed from a photo/)).toBeTruthy()
})
