import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (file) => readFileSync(join(root, file), 'utf8')

describe('Choose a paid plan from Home', () => {
  it('opens Subscriptions with the plans first', () => {
    expect(read('components/sections/HomeSection.jsx')).toContain("onChoosePlan={() => onNavigateSection?.('abonnemang', 'choose-plan')}")
    expect(read('App.jsx')).toContain("setMoreIntent({ id: Date.now(), targetId: 'abonnemang', plansOnly: targetId === 'choose-plan' })")
  })

  it('hides the free trial card only in that flow and keeps the plans, country and purchase parts', () => {
    const more = read('components/sections/MoreSection.jsx')
    expect(more).toContain("setPlansOnlyRequest(folder === 'abonnemang' && navigationIntent?.plansOnly === true)")
    expect(more).toContain("if (plansOnlyRequest && activeFolder !== 'abonnemang') setPlansOnlyRequest(false)")
    expect(more).toContain('{plansOnly ? null : <PlanUsagePanel')
    expect(more).toMatch(/<PlanComparison key=\{`plans-\$\{userId\}`\}/)
    expect(more).toMatch(/<CancelSubscriptionSelfService /)
    expect(more).toMatch(/<ContractWithdrawal /)
  })

  it('uses a compact country box in that flow only', () => {
    const css = read('components/billing/PlanComparison.css')
    // Country list on its own row, full width, so the whole name shows.
    expect(css).toMatch(/\.subscriptions-panel\.is-choose-plan \.plan-compare-country \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    expect(css).toMatch(/\.subscriptions-panel\.is-choose-plan \.plan-compare-country select \{ width: 100%;/)
  })

  it('points to Payment options whenever they are shown, without choosing or paying anything', () => {
    const plans = read('components/billing/PlanComparison.jsx')
    // Same condition as the Payment options fieldset: Home → Choose a paid plan and Settings → Subscriptions.
    expect(plans).toMatch(/\{\(!paid \|\| isUpgrade\) \? \(\s*<button\s+type="button"\s+className="plan-payment-hint"/)
    expect(plans.match(/\{\(!paid \|\| isUpgrade\) \? \(/g).length).toBeGreaterThanOrEqual(2)
    expect(plans).toContain("onClick={() => document.getElementById('plan-payment-options')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}")
    expect(plans).toContain('<fieldset className="plan-payment-mode" id="plan-payment-options">')
    expect(read('i18n/resources.js')).toContain("paymentOptionsBelow: 'Payment options below'")
    // Hidden for now (final compact design, 28 Dec 2026); tapping a plan scrolls there instead.
    expect(read('components/billing/PlanComparison.css')).toContain('.plan-compare .plan-payment-hint { display: none !important; }')
  })
})
