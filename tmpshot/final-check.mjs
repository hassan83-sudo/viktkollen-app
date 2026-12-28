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
for (const [bname, type, dev] of [['webkit-iPhone13', webkit, devices['iPhone 13']], ['webkit-iPhoneSE', webkit, devices['iPhone SE']], ['chromium-390', chromium, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  for (const entry of ['settings']) {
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
      const m = {}
      m.open = { scrollY: await page.evaluate(() => Math.round(scrollY)), headingTop: await top('.plan-compare-heading'), countryTop: await top('.plan-compare-country, .billing-country-picker, select') }
      await page.getByRole('radio', { name: /400 scans/ }).tap()
      await sleep(1200)
      m.afterTap = { paymentTop: await top('#plan-payment-options'), btn: await page.locator('button.plan-compare-continue').textContent(), checked: await page.getByRole('radio', { name: /400 scans/ }).isChecked() }
      await page.evaluate(() => document.querySelector('.plan-compare-heading').scrollIntoView({ block: 'start' }))
      await sleep(300)
      const before = await page.evaluate(() => Math.round(scrollY))
      await page.getByRole('radio', { name: /400 scans/ }).focus()
      await page.keyboard.press('ArrowRight')
      await sleep(900)
      m.keyboard = { scrollDelta: (await page.evaluate(() => Math.round(scrollY))) - before, btn: await page.locator('button.plan-compare-continue').textContent() }
      await page.evaluate(() => window.scrollTo(0, 0))
      await sleep(300)
      m.scrolledUp = { countryVisible: await page.getByLabel('Which country do you live in?').first().isVisible(), countryTop: await top('.plan-compare-country, select') }
      m.layout = await page.evaluate(() => {
        const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top + scrollY), Math.round(b.bottom + scrollY)] }
        const bar = document.querySelector('.plan-compare-checkout-bar')
        return {
          barPosition: bar ? getComputedStyle(bar).position : null,
          hintShown: !!document.querySelector('.plan-payment-hint') && getComputedStyle(document.querySelector('.plan-payment-hint')).display !== 'none',
          payCardH: [...document.querySelectorAll('.plan-payment-mode-option')].map(e => Math.round(e.getBoundingClientRect().height)),
          hintLines: [...document.querySelectorAll('.plan-payment-mode-choices .plan-compare-option-meta')].map(e => Math.round(e.getBoundingClientRect().height)),
          planCardH: [...document.querySelectorAll('.plan-compare-option')].map(e => Math.round(e.getBoundingClientRect().height)),
          summary: r('.plan-compare-summary'), btn: r('button.plan-compare-continue'), info: r('.plan-compare .billing-country-disclosure'),
          blur: getComputedStyle(document.querySelector('#abonnemang') || document.body).backdropFilter,
        }
      })
      m.checkoutCalls = checkoutCalls
      out.push(`${bname} ${entry}: ${JSON.stringify(m)}`)
    } catch (e) { out.push(`${bname} ${entry}: ERROR ${String(e.message).slice(0, 160)}`) }
    await browser.close()
  }
}
console.log(out.join('\n'))
