/**
 * #236: abonnemangssidan. Bygger prisnivåkorten från serverns jämförelse.
 * Inga priser, kvoter eller plan-id hittas på här: allt kommer från servern.
 * Bara matskanningen (gemensam med AI Natur) visas för kunder.
 */

export const SUBSCRIPTION_FEATURES = Object.freeze([
  'Matskanning och AI Natur med gemensam skanningskvot.',
  'Digital garderob.',
  'Matkalender.',
  'Checklistor.',
  'Packningslistor.',
  'Övriga tillgängliga funktioner.',
])

export const SUBSCRIPTION_INTRO = 'Alla abonnemang innehåller samma funktioner. Du väljer bara hur många skanningar du behöver.'

export const TIER_NOTES = Object.freeze([
  'Engångsköp gäller i 30 dagar utan automatisk förnyelse.',
  'Samma funktioner ingår oavsett betalningsalternativ.',
])

export const TIER_TERMS = 'Ingen bindningstid. Ingen uppsägningstid. Avsluta när du vill.'

export const PAYMENT_RULES = Object.freeze([
  'Prenumeration förnyas automatiskt.',
  'Engångsköp gäller i 30 dagar utan automatisk förnyelse.',
  'Samma funktioner och skanningskvoter oavsett betalningsalternativ.',
  'Uppgradering innebär att hela priset för den nya nivån betalas och en ny betalningsperiod startar direkt.',
  'Oanvända skanningar överförs vid uppgradering. Exempel: 50 kvar + 400 nya = 450 skanningar.',
  'Överföringen sker endast en gång per verifierad uppgraderingsbetalning.',
  'Vid nästa ordinarie förnyelse återställs kvoten till abonnemangets ordinarie antal.',
  'Nedgradering gäller från nästa betalningsperiod för prenumerationer.',
  'Ingen automatisk återbetalning.',
])

export const CANCEL_TEXT = 'Du kan fortsätta använda alla funktioner som ingår i ditt abonnemang fram till slutet av den betalda perioden. Ingen ytterligare debitering sker.'

function scanLimit(plan) {
  const row = Array.isArray(plan?.quotas) ? plan.quotas.find((quota) => quota?.key === 'food_scan') : null
  const limit = Number(row?.limit)
  return plan?.complete === true && Number.isInteger(limit) && limit >= 0 ? limit : null
}

/**
 * actions: subscribe + one_time (ingen betald period), upgrade (dyrare nivå
 * under betald period), downgrade (billigare nivå, bara för prenumeration),
 * none (nuvarande nivå, eller inte till salu).
 */
export function buildSubscriptionTiers(comparison, { renews = false } = {}) {
  const plans = Array.isArray(comparison?.plans) ? comparison.plans : []
  const paid = plans.filter((plan) => plan && plan.complimentary !== true && typeof plan.name === 'string')
  const onPaidPlan = paid.some((plan) => plan.current === true)
  return paid.map((plan) => {
    const offerKey = typeof plan.offerKey === 'string' ? plan.offerKey : ''
    const forSale = plan.forSale === true && Boolean(offerKey)
    let actions = []
    if (plan.current === true) actions = []
    else if (!forSale) actions = []
    else if (plan.change === 'upgrade') actions = ['upgrade']
    else if (plan.change === 'downgrade') actions = renews ? ['downgrade'] : []
    else if (!onPaidPlan) actions = ['subscribe', 'one_time']
    return {
      actions,
      current: plan.current === true,
      downgradeLater: plan.change === 'downgrade' && !renews && forSale,
      forSale,
      name: plan.name,
      offerKey,
      priceText: plan.priceText,
      scans: scanLimit(plan),
    }
  })
}

/** Gratisnivåns skanningar enligt servern, eller null om den inte går att visa. */
export function freeScanLimit(comparison) {
  const plans = Array.isArray(comparison?.plans) ? comparison.plans : []
  return scanLimit(plans.find((plan) => plan?.complimentary === true))
}

/** Förnyas automatiskt: bara när servern har en kommande debitering. */
export function renewsAutomatically(overview) {
  return Boolean(overview?.nextCharge)
}
