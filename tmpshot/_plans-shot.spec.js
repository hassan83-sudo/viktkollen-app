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
    const heading = page.getByText('Choose a plan', { exact: true }).first()
    await heading.scrollIntoViewIfNeeded()
    await page.evaluate(() => { const el = [...document.querySelectorAll('h3')].find(h => h.textContent === 'Choose a plan'); if (el) window.scrollBy(0, el.getBoundingClientRect().top - 330) })
    await page.waitForTimeout(400)
    await page.screenshot({ path: `/tmp/shot-${width}.png` })
    const btn = page.locator('button.plan-compare-continue')
    const info = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top + window.scrollY), Math.round(b.width), Math.round(b.height)] }
      const opts = [...document.querySelectorAll('.plan-compare-option')].map(li => { const b = li.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top + window.scrollY), Math.round(b.width)] })
      const pays = [...document.querySelectorAll('.plan-payment-mode-option')].map(li => { const b = li.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top + window.scrollY), Math.round(b.width)] })
      const lines = (sel) => [...document.querySelectorAll(sel)].map(e => { const lh = parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.2; return Math.round(e.getBoundingClientRect().height / lh) })
      const hts = (sel) => [...document.querySelectorAll(sel)].map(e => Math.round(e.getBoundingClientRect().height))
      return { scansLines: lines('.plan-compare-option-scans'), priceLines: lines('.plan-compare-option-price'), payTitleLines: lines('.plan-payment-mode-option strong'), payHintLines: lines('.plan-payment-mode-option .plan-compare-option-meta'), cardH: hts('.plan-compare-option'), payH: hts('.plan-payment-mode-option'), priceFont: document.querySelector('.plan-compare-option-price') && getComputedStyle(document.querySelector('.plan-compare-option-price')).fontSize, heading: r('.plan-compare-heading'), continue: r('button.plan-compare-continue'), opts, pays, overflowX: document.documentElement.scrollWidth - window.innerWidth }
    })
    console.log('W' + width + ' ' + JSON.stringify(info) + ' continueText=' + (await btn.count() ? await btn.textContent() : 'none'))
  })
}
