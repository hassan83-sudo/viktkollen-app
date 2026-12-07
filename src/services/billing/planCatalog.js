import { BILLING_INTERVALS, PLAN_PRICE_STATUS } from './catalog.js'
import {
  createLaunchCommercialQuotas,
  LAUNCH_UNMETERED_FEATURES,
  validateCommercialPlanCatalog,
} from './commercialPlanMatrix.js'
import { createEntitlement, numberLimit, unlimitedLimit } from './entitlementModel.js'
import { BILLING_FEATURES } from './features.js'

const PRELIMINARY_SEK_MAJOR = Object.freeze([
  4, 7, 9, 12, 15, 19, 29, 39, 49, 59, 69, 79, 89, 99,
])

// Existing setup and renewal code keeps these identifiers. Public sale is 12 SEK.
export const ADMIN_ONE_TIME_PLAN_ID = 'plan.prelim.sek.month.12'
export const ADMIN_RECURRING_SETUP_PLAN_ID = ADMIN_ONE_TIME_PLAN_ID
const ADMIN_HIDDEN_NINE_PLAN_ID = 'plan.prelim.sek.month.09'

export function isBillingAdminOnlyPlan(planId) {
  return planId === ADMIN_HIDDEN_NINE_PLAN_ID
}

const launchUnmetered = new Set(LAUNCH_UNMETERED_FEATURES)

function entitlementsFor(quotas) {
  const entries = { ...unmeteredEntitlements() }
  const limitByFeature = new Map(Object.values(quotas).map((quota) => [quota.feature, quota.limit]))
  // Nature shares food.scan's allowance; no second pool of free requests.
  limitByFeature.set('ai.nature.identification', limitByFeature.get('food.scan'))
  for (const [id, feature] of Object.entries(BILLING_FEATURES)) {
    if (!feature.metered) continue
    entries[id] = createEntitlement({
      enabled: true,
      feature: id,
      limit: launchUnmetered.has(id) ? unlimitedLimit() : numberLimit(limitByFeature.get(id)),
      quota_status: PLAN_PRICE_STATUS.PRELIMINARY,
      unit: feature.unit,
    })
  }
  return entries
}

function unmeteredEntitlements() {
  const entries = {}
  for (const [id, feature] of Object.entries(BILLING_FEATURES)) {
    if (feature.metered) continue
    entries[id] = createEntitlement({
      enabled: true,
      feature: id,
      limit: unlimitedLimit(),
      quota_status: PLAN_PRICE_STATUS.PRELIMINARY,
      unit: feature.unit,
    })
  }
  return entries
}

function createPlan({
  commercial_quotas,
  commercial_status,
  display_order,
  entitlements,
  id,
  name,
  price_minor,
}) {
  return Object.freeze({
    active: true,
    billing_interval: 'month',
    billing_period: 'month',
    commercial_quotas,
    commercial_status,
    configurability: PLAN_PRICE_STATUS.ADMIN_CONFIGURABLE,
    currency: 'SEK',
    display_order,
    entitlements: Object.freeze(entitlements),
    id,
    name,
    price_minor,
    price_status: PLAN_PRICE_STATUS.PRELIMINARY,
    version: 1,
  })
}

const freeQuotas = createLaunchCommercialQuotas('plan.free')
const freePlan = createPlan({
  commercial_quotas: freeQuotas,
  commercial_status: 'ACTIVE',
  display_order: 0,
  entitlements: Object.freeze(entitlementsFor(freeQuotas)),
  id: 'plan.free',
  name: 'Free',
  price_minor: 0,
})

const paidPlans = PRELIMINARY_SEK_MAJOR.map((major, index) => {
  const id = `plan.prelim.sek.month.${String(major).padStart(2, '0')}`
  const commercialQuotas = createLaunchCommercialQuotas(id)
  return createPlan({
    commercial_quotas: commercialQuotas,
    commercial_status: 'PRELIMINARY',
    display_order: index + 1,
    entitlements: Object.freeze(entitlementsFor(commercialQuotas)),
    id,
    name: `Prelim ${major} SEK/month`,
    price_minor: major * 100,
  })
})

validateCommercialPlanCatalog([freePlan, ...paidPlans])

// A separate snapshot keeps the paid quota and existing SumUp subscriptions intact.
export const TRIAL_PLAN_ID = 'plan.trial.30days'
export const PUBLIC_PAID_PLAN_ID = 'plan.prelim.sek.month.12'
// #236: the five plans that may be bought. Only the scan quota differs.
export const PUBLIC_PAID_PLAN_IDS = Object.freeze([
  'plan.prelim.sek.month.12',
  'plan.prelim.sek.month.19',
  'plan.prelim.sek.month.29',
  'plan.prelim.sek.month.39',
  'plan.prelim.sek.month.49',
])

export function isPublicPaidPlan(planId) {
  return PUBLIC_PAID_PLAN_IDS.includes(planId)
}

// Plan lists show a neutral offer key (sek-<öre>) instead of internal plan ids.
export function planIdFromOfferKey(value) {
  const match = /^sek-([1-9][0-9]{0,7})$/.exec(String(value || ''))
  if (!match) return ''
  const matches = listActivePlans().filter((plan) => plan.id !== 'plan.free' && plan.currency === 'SEK'
    && plan.price_minor === Number(match[1]))
  return matches.length === 1 ? matches[0].id : ''
}
const trialBase = paidPlans.find((plan) => plan.id === PUBLIC_PAID_PLAN_ID)
const trialQuotas = Object.freeze({
  ...trialBase.commercial_quotas,
  food_scan_requests: Object.freeze({ ...trialBase.commercial_quotas.food_scan_requests, limit: 5 }),
})
const trialPlan = createPlan({
  commercial_quotas: trialQuotas,
  commercial_status: 'ACTIVE',
  display_order: 15,
  entitlements: entitlementsFor(trialQuotas),
  id: TRIAL_PLAN_ID,
  name: '30 dagar gratis',
  price_minor: 0,
})
export const defaultPlanCatalog = Object.freeze([freePlan, ...paidPlans])

export function listActivePlans(catalog = defaultPlanCatalog) {
  return catalog.filter((plan) => plan.active).sort((a, b) => a.display_order - b.display_order)
}

export function getPlanById(planId, catalog = defaultPlanCatalog) {
  return catalog.find((plan) => plan.id === planId)
    || (catalog === defaultPlanCatalog && planId === TRIAL_PLAN_ID ? trialPlan : null)
}

export function validatePlan(plan = {}) {
  if (!plan.id || typeof plan.id !== 'string') {
    const error = new Error('invalid_plan_id')
    error.code = 'invalid_plan_id'
    throw error
  }
  if (!Number.isInteger(plan.price_minor) || plan.price_minor < 0) {
    const error = new Error('invalid_price')
    error.code = 'invalid_price'
    throw error
  }
  if (plan.currency !== 'SEK') {
    const error = new Error('unsupported_currency')
    error.code = 'unsupported_currency'
    throw error
  }
  if (!BILLING_INTERVALS.includes(plan.billing_interval)) {
    const error = new Error('invalid_billing_interval')
    error.code = 'invalid_billing_interval'
    throw error
  }
  if (!Number.isInteger(plan.version) || plan.version < 1) {
    const error = new Error('invalid_plan_version')
    error.code = 'invalid_plan_version'
    throw error
  }
  return plan
}

export function getPlanEntitlement(plan, featureId) {
  return plan?.entitlements?.[featureId] || null
}

export const preliminarySekMonthMajors = PRELIMINARY_SEK_MAJOR
