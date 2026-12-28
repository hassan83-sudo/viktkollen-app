import { chromium, webkit, devices } from 'playwright'
import { buildPlanComparison } from '/vercel/viktkollen-app/src/services/billing/planComparison.js'
import { defaultPlanCatalog } from '/vercel/viktkollen-app/src/services/billing/planCatalog.js'
const base = 'https://127.0.0.1:5174'
const comparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: defaultPlanCatalog.map((p) => ({ ...p, enabled_for_sale: p.price_minor > 0 })) })
const now = Math.floor(Date.now() / 1000)
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'shot@example.test', id: '00000000-0000-4000-8000-000000000002', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const json = (route, body) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status: 200 })
const out = []
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
for (const [bname, type, dev] of [['webkit-402x644', webkit, { ...devices['iPhone 13'], viewport: { width: 402, height: 644 } }]]) {
  for (const entry of ['home', 'settings']) {
    const browser = await type.launch()
    try {
      const ctx = await browser.newContext({ ...dev, ignoreHTTPSErrors: true, locale: 'en-GB' })
      const page = await ctx.newPage()
      await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
      await page.route('**/api/billing/capability', (r) => json(r, { billing_admin: false }))
      await page.route('**/api/billing/plans**', (r) => json(r, { ok: true, comparison, public_auto_renew_available: true }))
      await page.route('**/api/billing/subscription**', (r) => json(r, { ok: true, accessGranted: false, subscription: null }))
      await page.route('**/api/billing/quota**', (r) => json(r, { ok: true, quota: { remaining: 5 } }))
      await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
      await page.goto(base + '/')
      const nav = page.getByRole('navigation', { name: 'Main navigation' })
      await nav.getByRole('link', { name: 'Settings', exact: true }).waitFor({ timeout: 40000 })
      if (entry === 'settings') {
        await nav.getByRole('link', { name: 'Settings', exact: true }).click()
        await page.getByRole('button', { name: /^Subscriptions?$/ }).first().click()
      } else {
        const b = page.getByRole('button', { name: /Choose a paid plan/ }).first()
        if (!(await b.count())) { out.push(`${bname} ${entry}: no "Choose a paid plan" entry on Home`); await browser.close(); continue }
        await b.click()
      }
      await page.getByRole('radiogroup', { name: 'Choose a plan' }).waitFor({ timeout: 20000 })
      let checkoutCalls = 0
      await page.route('**/api/billing/checkout**', (r) => { checkoutCalls += 1; return r.abort() })
      await sleep(1200)
      const top = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null }, sel)
      const snap = async (label) => page.evaluate((label) => {
        const radios = [...document.querySelectorAll('input[type=radio]')]
        return {
          label,
          planComparisons: document.querySelectorAll('.plan-compare').length,
          planTierRadios: document.querySelectorAll('input[name="plan-tier"]').length,
          payRadios: document.querySelectorAll('input[name="payment-mode"]').length,
          checkedPlan: radios.filter(r => r.name === 'plan-tier' && r.checked).length,
          selectedPlanClass: document.querySelectorAll('.plan-compare-option--selected input[name="plan-tier"]').length,
          checkedPay: radios.filter(r => r.name === 'payment-mode' && r.checked).length,
          selectedPayClass: document.querySelectorAll('.plan-payment-mode-option.plan-compare-option--selected').length,
          continues: [...document.querySelectorAll('button')].filter(b => /^Continue with/.test(b.textContent.trim())).length,
          country: document.querySelector('.plan-compare-country select')?.value,
          region: document.querySelectorAll('.plan-compare-country select')[1]?.value || '',
          disabled: document.querySelector('button.plan-compare-continue')?.disabled,
          consent: document.querySelector('.plan-payment-mode-consent input')?.checked ?? null,
          summary: document.querySelector('.plan-compare-summary')?.textContent,
        }
      }, label)
      const m = { steps: [] }
      const country = page.locator('.plan-compare-country select').first()
      const region = () => page.locator('.plan-compare-country select').nth(1)
      await page.getByRole('radio', { name: /Auto-renewal/ }).tap().catch(() => {})
      await page.locator('.plan-payment-mode-consent input').check().catch(() => {})
      m.steps.push(await snap('SE auto+consent'))
      const seq = [['US','US-CA'],['FR',''],['US','US-DE'],['SE',''],['US','US-CA'],['US','US-DE'],['FR',''],['SE','']]
      for (let round = 0; round < 3; round++) {
        for (const [c, r] of seq) {
          await country.selectOption(c, { timeout: 4000 }).catch((e) => m.steps.push({ label: 'country-fail ' + c, e: String(e.message).slice(0, 80) }))
          if (r) await region().selectOption(r, { timeout: 4000 }).catch((e) => m.steps.push({ label: 'region-fail ' + r, e: String(e.message).slice(0, 80) }))
          await page.getByRole('radio', { name: round % 2 ? /700 scans/ : /250 scans/ }).tap().catch(() => {})
        }
        m.steps.push(await snap('after round ' + round))
      }
      m.checkoutCalls = checkoutCalls
      out.push(`${bname} ${entry}: ${JSON.stringify(m)}`)
    } catch (e) { out.push(`${bname} ${entry}: ERROR ${String(e.message).slice(0, 160)}`) }
    await browser.close()
  }
}
console.log(out.join('\n'))
