import { test, expect } from '@playwright/test'
import { buildPlanComparison } from '../../src/services/billing/planComparison.js'
import { defaultPlanCatalog } from '../../src/services/billing/planCatalog.js'

const supabaseUrl = 'http://127.0.0.1:54321'
const comparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: defaultPlanCatalog.map((p) => ({ ...p, enabled_for_sale: p.price_minor > 0 })) })
const now = Math.floor(Date.now() / 1000)
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'shot@example.test', id: '00000000-0000-4000-8000-000000000002', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const json = (route, body) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status: 200 })

for (const width of [390, 360, 320]) {
  test(`plans ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.route(`${supabaseUrl}/**`, (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
    await page.route('**/api/billing/capability', (r) => json(r, { billing_admin: false }))
    await page.route('**/api/billing/plans**', (r) => json(r, { ok: true, comparison, public_auto_renew_available: true }))
    await page.route('**/api/billing/subscription**', (r) => json(r, { ok: true, accessGranted: false, subscription: null }))
    await page.route('**/api/billing/quota**', (r) => json(r, { ok: true, quota: { remaining: 5 } }))
    await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
    await page.goto('/')
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Settings', exact: true }).click({ timeout: 30000 })
    await page.getByRole('button', { name: /^Subscriptions?$/ }).first().click()
    await expect(page.getByRole('radiogroup', { name: 'Choose a plan' })).toBeVisible({ timeout: 15000 })
    await page.waitForTimeout(800)
    const country = page.locator('.plan-compare-country select, .plan-compare select').first()
    if (await country.count()) { try { await country.selectOption({ label: 'Sweden' }) } catch {} }
    await page.waitForTimeout(500)
    const m = await page.evaluate(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms))
      const rect = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)] }
      const btn = document.querySelector('button.plan-compare-continue')
      const bar = document.querySelector('.plan-compare-checkout-bar')
      const nav = document.querySelector('nav[aria-label="Main navigation"]')
      const blockers = []; for (let e = bar?.parentElement; e; e = e.parentElement) { const cs = getComputedStyle(e); if (!['visible','clip'].includes(cs.overflowY) || !['visible','clip'].includes(cs.overflowX)) blockers.push((e.className || e.tagName).toString().slice(0, 40) + ':' + cs.overflowX + '/' + cs.overflowY) }
      const h = [...document.querySelectorAll('h3')].find(x => x.textContent === 'Choose a plan')
      window.scrollTo(0, 0); h.scrollIntoView({ block: 'start' }); await sleep(300)
      const top = { btn: rect(btn), nav: rect(nav), vh: innerHeight }
      const radios = [...document.querySelectorAll('input[name="plan-tier"]')]; radios[2].click(); await sleep(300)
      const textAfterPick = btn.textContent
      window.scrollTo(0, document.documentElement.scrollHeight); await sleep(400)
      const bottomState = { btn: rect(btn), nav: rect(nav) }
      const others = ['.plan-payment-mode', '.plan-payment-mode-consent', '.plan-compare-option-list'].map(sel => [sel, rect(document.querySelector(sel))])
      const after = bar.nextElementSibling; 
      return { blockers, top, textAfterPick, bottomState, others, nextAfterBar: after ? [after.className.toString().slice(0,30), rect(after)] : null }
    })
    console.log('W' + width + ' ' + JSON.stringify(m))
  })
}
