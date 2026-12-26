// Public prices and scan allowances for the Pricing & Plans card, read from the
// app's own plan catalog so the card follows future price or quota changes.
import { getPlanById, PUBLIC_PAID_PLAN_IDS, TRIAL_PLAN_ID } from '../services/billing/planCatalog.js'

const PERIOD_DAYS = 30

function scanAllowance(plan) {
  const value = plan?.entitlements?.['ai.nature.identification']?.limit?.value ?? plan?.entitlements?.['food.scan']?.limit?.value
  return Number.isInteger(value) && value > 0 ? value : null
}

export function publicPricingPlans() {
  return PUBLIC_PAID_PLAN_IDS
    .map((id) => getPlanById(id))
    .filter((plan) => plan && Number.isInteger(plan.price_minor) && plan.price_minor > 0 && scanAllowance(plan))
    .map((plan) => ({ id: plan.id, priceSek: plan.price_minor / 100, scans: scanAllowance(plan), days: PERIOD_DAYS }))
}

export function freeTrialAllowance() {
  return { scans: scanAllowance(getPlanById(TRIAL_PLAN_ID)) || 0, days: PERIOD_DAYS }
}

export const PRICING_COPY = Object.freeze({
  en: Object.freeze({
    title: 'Pricing & Plans',
    summary: 'Prices, scans and the free trial',
    price: 'Price (SEK)',
    scans: 'Scans',
    period: 'Period',
    days: (n) => `${n} days`,
    money: (n) => `${n} SEK`,
    trialTitle: 'Free trial',
    trial: (scans, days) => `${scans} free scans within ${days} days. No payment details required. No automatic charges.`,
    payment: 'Payments are processed by SumUp.',
  }),
  sv: Object.freeze({
    title: 'Priser & planer',
    summary: 'Priser, skanningar och gratisperioden',
    price: 'Pris (kr)',
    scans: 'Skanningar',
    period: 'Period',
    days: (n) => `${n} dagar`,
    money: (n) => `${n} kr`,
    trialTitle: 'Gratisperiod',
    trial: (scans, days) => `${scans} gratis skanningar inom ${days} dagar. Inga betaluppgifter krävs. Inga automatiska debiteringar.`,
    payment: 'Betalningar hanteras av SumUp.',
  }),
})

export function pricingCopy(language) {
  return String(language || '').toLowerCase().startsWith('sv') ? PRICING_COPY.sv : PRICING_COPY.en
}
